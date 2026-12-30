(function() {
  const TIP_ID = 'dacs-global-tip';
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Spring-like easing for a lively but smooth entrance.
  const EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
  // Direction the tip slides in from: 1 = it sits below the anchor (slides up),
  // -1 = it sits above (slides down). Set per-show so the motion points sensibly.
  let dir = 1;

  function getEl() {
    let el = document.getElementById(TIP_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TIP_ID;
      el.style.cssText = 'position:fixed;z-index:99999;background:linear-gradient(160deg,#1f2937,#111827);color:#f9fafb;font-size:13px;font-weight:500;line-height:1.6;padding:13px 16px;border-radius:13px;border:1px solid rgba(255,255,255,0.10);box-shadow:0 16px 40px rgba(0,0,0,0.40);max-width:300px;pointer-events:none;opacity:0;transform-origin:top center;will-change:transform,opacity;';
      document.body.appendChild(el);
    }
    return el;
  }

  // Render either a plain string (legacy data-tip) or a clearer, formatted
  // layout when a title and/or newline-separated steps are provided. Steps that
  // start with "1) ", "- ", or "• " are shown as a tidy list with the marker
  // pulled into its own column so the text aligns cleanly.
  function render(el, title, body) {
    el.innerHTML = '';
    if (title) {
      const h = document.createElement('div');
      h.textContent = title;
      h.style.cssText = 'font-weight:800;font-size:12.5px;letter-spacing:.02em;color:#fff;margin-bottom:7px;padding-bottom:7px;border-bottom:1px solid rgba(255,255,255,0.12);';
      el.appendChild(h);
    }
    const lines = String(body).split('\n').map(s => s.trim()).filter(Boolean);
    const looksLikeList = lines.length > 1 && lines.some(l => /^(\d+[\).]|[-•])\s/.test(l));
    if (looksLikeList) {
      lines.forEach((line, i) => {
        const m = line.match(/^(\d+[\).]|[-•])\s+(.*)$/);
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;' + (i ? 'margin-top:6px;' : '');
        const marker = document.createElement('span');
        marker.textContent = m ? m[1].replace(')', '').replace('.', '') : '•';
        marker.style.cssText = 'flex:none;min-width:16px;text-align:center;font-weight:800;color:#6ee7b7;';
        const txt = document.createElement('span');
        txt.textContent = m ? m[2] : line;
        txt.style.cssText = 'color:#e5e7eb;';
        row.appendChild(marker); row.appendChild(txt);
        el.appendChild(row);
      });
    } else {
      const p = document.createElement('div');
      p.textContent = body;
      el.appendChild(p);
    }
  }

  function show(tip) {
    const el = getEl();
    render(el, tip.getAttribute('data-tip-title'), tip.getAttribute('data-tip'));
    const r = tip.getBoundingClientRect();
    el.style.transition = 'none';
    el.style.opacity = '0';
    el.style.display = 'block';
    const ew = el.offsetWidth, eh = el.offsetHeight;
    // prefer below, fallback above
    let top = r.bottom + 10; dir = 1;
    if (top + eh > window.innerHeight - 10) { top = r.top - eh - 10; dir = -1; }
    let left = r.left + r.width / 2 - ew / 2;
    if (left < 10) left = 10;
    if (left + ew > window.innerWidth - 10) left = window.innerWidth - ew - 10;
    el.style.top = top + 'px';
    el.style.left = left + 'px';
    el.style.transformOrigin = dir === 1 ? 'top center' : 'bottom center';
    if (REDUCED) {
      el.style.transform = 'none';
      el.style.transition = 'opacity .15s ease';
      requestAnimationFrame(() => { el.style.opacity = '1'; });
      return;
    }
    // Start slightly offset toward the anchor and scaled down, then spring in.
    el.style.transform = 'translateY(' + (dir * 8) + 'px) scale(.94)';
    requestAnimationFrame(() => {
      el.style.transition = 'opacity .18s ease, transform .28s ' + EASE;
      el.style.opacity = '1';
      el.style.transform = 'translateY(0) scale(1)';
    });
  }

  function hide() {
    const el = document.getElementById(TIP_ID);
    if (!el) return;
    el.style.transition = REDUCED ? 'opacity .12s ease' : 'opacity .15s ease, transform .15s ease';
    el.style.opacity = '0';
    if (!REDUCED) el.style.transform = 'translateY(' + (dir * 6) + 'px) scale(.96)';
  }

  document.addEventListener('mouseover', function(e) {
    const tip = e.target.closest('.pc-help-tip[data-tip]');
    if (tip) show(tip);
  });
  document.addEventListener('mouseout', function(e) {
    const tip = e.target.closest('.pc-help-tip[data-tip]');
    if (tip) hide();
  });
  // Touch / tap support: tapping the "?" toggles the tip on phones (where there
  // is no hover). Tapping elsewhere dismisses it.
  document.addEventListener('click', function(e) {
    const tip = e.target.closest('.pc-help-tip[data-tip]');
    if (tip) { e.stopPropagation(); show(tip); }
    else hide();
  });
})();

window.useTweaks = function(defaults) {
  const [v, setV] = React.useState(defaults);
  const setT = React.useCallback((k, val) => {
    setV((prev) => typeof k === "object" ? { ...prev, ...k } : { ...prev, [k]: val });
  }, []);
  return [v, setT];
};
window.TweaksPanel = function() {
  return null;
};
window.TweakSection = function() {
  return null;
};
window.TweakColor = function() {
  return null;
};
window.TweakToggle = function() {
  return null;
};
window.TweakRadio = function() {
  return null;
};
const peso = (n, opts = {}) => {
  const { compact = false } = opts;
  if (compact && Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (compact && Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1).replace(/\.?0+$/, "") + "K";
  return n.toLocaleString("en-PH", { maximumFractionDigits: 0 });
};
const _staff = () => typeof window !== "undefined" && window.currentUserRole === "staff";
// 2C (0105): a stock cost move the main owner approved — its value is for owner
// accounts only, so staff see the row (and its state) but never its pesos, and
// their subtotals leave it out. Every total that is Spent still counts it.
const _hideStockCost = (m) => _staff() && (m._parts || [m]).some((p) => p.stkCostMoveId);
const _shownAmount = (m) => _hideStockCost(m) ? 0 : Number(m.amount) || 0;
// Project Control financial shortcuts recheck the role when invoked as well as
// when rendered. Encoding in the separate Expenses module is unchanged.
const _pcMoneyAction = (action) => (...args) => { if (!_staff()) return action(...args); };
// ── Recently opened project folders ──────────────────────────────────────
// Ids of the last few folders actually opened, most recent first, kept in
// localStorage so the order survives a reload. A convenience only — never a
// source of truth: every id is re-matched against the folders the user can
// currently see before it is shown, so a deleted (or hidden) project can't
// linger in the list. Storage failures are swallowed; a browser with
// localStorage blocked just gets the plain alphabetical list.
const _PC_RECENT_KEY = "dacs.pc.recentFolders";
const _PC_RECENT_MAX = 4;
function _pcRecentIds() {
  try {
    const raw = JSON.parse(localStorage.getItem(_PC_RECENT_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch (_) {
    return [];
  }
}
function _pcTouchFolder(id) {
  if (!id) return;
  try {
    const key = String(id);
    const next = [key, ..._pcRecentIds().filter((x) => x !== key)].slice(0, _PC_RECENT_MAX);
    localStorage.setItem(_PC_RECENT_KEY, JSON.stringify(next));
  } catch (_) {}
}
const Ico = {
  search: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("circle", { cx: "11", cy: "11", r: "8" }), /* @__PURE__ */ React.createElement("path", { d: "m21 21-4.3-4.3" })),
  bell: /* @__PURE__ */ React.createElement("svg", { width: "18", height: "18", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" }), /* @__PURE__ */ React.createElement("path", { d: "M10.3 21a1.94 1.94 0 0 0 3.4 0" })),
  chevron: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("polyline", { points: "6 9 12 15 18 9" })),
  arrowL: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "19", y1: "12", x2: "5", y2: "12" }), /* @__PURE__ */ React.createElement("polyline", { points: "12 19 5 12 12 5" })),
  trendUp: /* @__PURE__ */ React.createElement("svg", { width: "11", height: "11", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.5", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("polyline", { points: "22 7 13.5 15.5 8.5 10.5 2 17" }), /* @__PURE__ */ React.createElement("polyline", { points: "16 7 22 7 22 13" })),
  plus: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "5", x2: "12", y2: "19" }), /* @__PURE__ */ React.createElement("line", { x1: "5", y1: "12", x2: "19", y2: "12" })),
  download: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }), /* @__PURE__ */ React.createElement("polyline", { points: "7 10 12 15 17 10" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "15", x2: "12", y2: "3" })),
  calendar: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "16", y1: "2", x2: "16", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "2", x2: "8", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "3", y1: "10", x2: "21", y2: "10" })),
  bldg: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "4", y: "2", width: "16", height: "20", rx: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "9", y1: "22", x2: "9", y2: "18" }), /* @__PURE__ */ React.createElement("line", { x1: "15", y1: "22", x2: "15", y2: "18" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "7", x2: "10", y2: "7" }), /* @__PURE__ */ React.createElement("line", { x1: "14", y1: "7", x2: "16", y2: "7" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "11", x2: "10", y2: "11" }), /* @__PURE__ */ React.createElement("line", { x1: "14", y1: "11", x2: "16", y2: "11" })),
  receipt: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2H4z" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "9", x2: "16", y2: "9" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "13", x2: "14", y2: "13" })),
  doc: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" }), /* @__PURE__ */ React.createElement("polyline", { points: "14 2 14 8 20 8" })),
  chart: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "18", y1: "20", x2: "18", y2: "10" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "20", x2: "12", y2: "4" }), /* @__PURE__ */ React.createElement("line", { x1: "6", y1: "20", x2: "6", y2: "14" })),
  pencil: /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" }), /* @__PURE__ */ React.createElement("path", { d: "M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" })),
  trash: /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("polyline", { points: "3 6 5 6 21 6" }), /* @__PURE__ */ React.createElement("path", { d: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" }), /* @__PURE__ */ React.createElement("path", { d: "M10 11v6" }), /* @__PURE__ */ React.createElement("path", { d: "M14 11v6" }), /* @__PURE__ */ React.createElement("path", { d: "M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" })),
  checkCircle: /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M22 11.08V12a10 10 0 1 1-5.93-9.14" }), /* @__PURE__ */ React.createElement("polyline", { points: "22 4 12 14.01 9 11.01" })),
  undo: /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M3 7v6h6" }), /* @__PURE__ */ React.createElement("path", { d: "M3 13a9 9 0 1 0 3-7.7L3 8" })),
  sparkles: /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" }), /* @__PURE__ */ React.createElement("path", { d: "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" })),
  folder: /* @__PURE__ */ React.createElement("svg", { width: "15", height: "15", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" }))
};
// Chevron that rotates 180° when its section is open. Used by every collapsible
// block on the Project Control overview so they all animate identically.
function _pcChev(open, size, color) {
  return /* @__PURE__ */ React.createElement(
    "span",
    { className: "pc-chev" + (open ? " is-open" : ""), style: color ? { color } : void 0, "aria-hidden": "true" },
    /* @__PURE__ */ React.createElement(
      "svg",
      { width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" },
      /* @__PURE__ */ React.createElement("polyline", { points: "6 9 12 15 18 9" })
    )
  );
}
// Eye / eye-off — the "show figures" affordance on the Gross Profit banner.
function _pcEye(open, size) {
  const s = size || 15;
  const p = { width: s, height: s, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" };
  return open ? /* @__PURE__ */ React.createElement(
    "svg",
    p,
    /* @__PURE__ */ React.createElement("path", { d: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" }),
    /* @__PURE__ */ React.createElement("circle", { cx: 12, cy: 12, r: 3 })
  ) : /* @__PURE__ */ React.createElement(
    "svg",
    p,
    /* @__PURE__ */ React.createElement("path", { d: "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" }),
    /* @__PURE__ */ React.createElement("line", { x1: 1, y1: 1, x2: 23, y2: 23 })
  );
}
function shortRef(prefix, id) {
  return id ? `${prefix}-${String(id).slice(0, 6).toUpperCase()}` : "\u2014";
}
const LIABILITY_KEYWORDS = ["sss", "philhealth", "pag-ibig", "pagibig", "tax", "liability", "statutory", "contribution", "withholding"];
const INDIRECT_KEYWORDS = ["supervisor", "supervision", "coordinator", "coordination", "procurement", "manager", "officer", "foreman", "indirect", "overhead", "admin"];
function classifyLabor(role, name) {
  const s = ((role || "") + " " + (name || "")).toLowerCase();
  if (LIABILITY_KEYWORDS.some((k) => s.includes(k))) return "liability";
  if (INDIRECT_KEYWORDS.some((k) => s.includes(k))) return "indirect";
  return "direct";
}
// "Petty cash" (· the buyer's name when known) for a row paid from a staff
// buyer's petty cash (0122). A label only: no amount, never in a money sum.
function _pcTag(uid) { return window.DacsPettyCash ? window.DacsPettyCash.tag(uid) : "Petty cash"; }
function mapPayrollDoc(d) {
  const type = d.laborType === "direct" || d.laborType === "indirect" || d.laborType === "liability" ? d.laborType : classifyLabor(d.role, d.workerName);
  const dateTime = (d.paymentDate || "").toString();
  return {
    id: d.id,
    projectId: d.projectId,
    date: dateTime.slice(0, 10),
    dateTime,
    name: d.workerName || "\u2014",
    role: d.role || "",
    type,
    hours: Number(d.hours) || 0,
    amount: Number(d.totalSalary) || 0,
    // Statutory burden follows the worker it was paid for: a coordinator's SSS is
    // overhead, a mason's SSS is labor. Legacy rows have no flag => treated as direct.
    liabilityFor: d.liabilityFor === "indirect" ? "indirect" : "direct",
    contractId: d.contractId || null,
    payMilestone: d.payMilestone || "",
    paymentMethod: (d.paymentMethod || "").toString(),
    pettyCashBy: d.pettyCashBy || null,
    // The list is loaded without its photos; `_lazy` says which rows have one.
    hasPhoto: !!((d._lazy && d._lazy.receiptImages) || (Array.isArray(d.receiptImages) && d.receiptImages.some(Boolean))),
    ref: shortRef("PAY", d.id)
  };
}
const PC_EXPENSE_IMAGE_FIELDS = ["poImageUrl", "deliveryReceiptUrl", "supplierInvoiceUrl", "paymentReceiptUrl"];
// Full expense rows (with their photos), fetched one at a time when a photo is
// actually viewed. Cleared on every expenses snapshot so an edited photo shows.
const _pcFullExpense = /* @__PURE__ */ new Map();
function pcHydrateExpense(m) {
  if (!m || !m.lazyImages) return Promise.resolve(m);
  if (!_pcFullExpense.has(m.id)) {
    const p = db.collection("expenses").doc(m.id).get().then((s) => {
      if (!s.exists) return m;
      const f = mapExpenseDoc({ id: s.id, ...s.data() });
      return { ...m, docs: f.docs, docUrls: f.docUrls, receipts: f.receipts, firstReceipt: f.firstReceipt, lazyImages: false };
    });
    p.catch(() => _pcFullExpense.delete(m.id));
    _pcFullExpense.set(m.id, p);
  }
  return _pcFullExpense.get(m.id);
}
function mapExpenseDoc(d) {
  const dateTime = (d.dateTime || "").toString();
  const date = dateTime.slice(0, 10);
  const docUrls = {
    po: d.poImageUrl || "",
    dr: d.deliveryReceiptUrl || "",
    si: d.supplierInvoiceUrl || "",
    pay: d.paymentReceiptUrl || ""
  };
  // A photo-free list row (.omit) says which photos exist via `_lazy`.
  const lz = d._lazy || {};
  const docs = {
    po: !!docUrls.po || !!lz.poImageUrl,
    dr: !!docUrls.dr || !!lz.deliveryReceiptUrl,
    si: !!docUrls.si || !!lz.supplierInvoiceUrl,
    pay: !!docUrls.pay || !!lz.paymentReceiptUrl
  };
  const receipts = Array.isArray(d.receiptImages) && d.receiptImages.length ? d.receiptImages : d.receiptURL ? [d.receiptURL] : [];
  return {
    id: d.id,
    projectId: d.projectId,
    // Set only on a purchase for a project with NO billing period (0096).
    folderId: d.projectId ? null : d.folderId || null,
    date,
    dateTime,
    // full timestamp for date+time display
    name: d.expenseName || d.description || "\u2014",
    category: (d.category || "").toString(),
    supplier: d.supplierName || d.vendor || "",
    amount: Number(d.amount) || 0,
    paymentMethod: (d.paymentMethod || "").toString(),
    // GCASH / LALAMOVE / CASH / BANK / etc.
    notes: (d.notes || "").toString(),
    quantity: Number(d.quantity) || 1,
    coverExpense: !!d.coverExpense,
    // flagged as a "cover expense" (no budget remaining)
    // One expense split across billing periods — lists show it as one row
    // (expense-split-rows.js). Display only; totals use every part.
    splitGroup: d.splitGroup || "",
    splitIndex: Number(d.splitIndex) || 0,
    splitTotal: Number(d.splitTotal) || 0,
    purchaseLineId: d.purchaseLineId || null,
    purchaseChargeId: d.purchaseChargeId || null,
    // 2C (0105): a row an approved stock cost move wrote — read-only; the main
    // owner reverses the cost move in Requests → Stock.
    stkCostMoveId: d.stkCostMoveId || null,
    docs,
    docUrls,
    receipts,
    firstReceipt: receipts[0] || docUrls.si || docUrls.dr || docUrls.po || docUrls.pay || "",
    // true = photos exist but aren't loaded yet — pcHydrateExpense(m) fetches them
    lazyImages: Object.keys(lz).length > 0,
    ref: shortRef("EXP", d.id)
  };
}
function mapMonthlyProject(d) {
  return {
    id: d.id,
    folderId: d.folderId,
    month: d.month || "",
    year: d.year || "",
    monthlyBudget: Number(d.monthlyBudget) || 0,
    billingNumber: Number(d.billingNumber) || 0,
    fundingType: d.fundingType || "",
    // 'president' = cover-expense period
    partialNo: Number(d.partialNo) || 0,
    // 1, 2, … = a downpayment after the project's first (pfNumberDownpayments)
    payment: d.payment || null
    // 0142/0143: { method, bank, reference, receiptPath } of a client billing; owner only, null = not recorded
  };
}
// Project Overhead is ONE bucket: the support people (coordinator, site
// supervision, procurement — payroll tagged 'indirect') PLUS the site operating
// costs (electricity, fuel, rent — overheadExpenses). Indirect pay therefore
// leaves Labor Cost and lands here, so it is never counted twice.
//
// A payroll row belongs to Overhead if it IS indirect pay, or if it is the statutory
// burden OF an indirect worker (a coordinator's SSS is overhead; a mason's is labor).
function _isOverheadPay(p) {
  return p.type === "indirect" || (p.type === "liability" && p.liabilityFor === "indirect");
}
function _projOverhead(c) { return c.overhead || 0; }
function _projSpent(c) { return (c.labor || 0) + (c.material || 0) + _projOverhead(c); }
// ── Percentage-of-completion ──────────────────────────────────
// Contract revenue is only EARNED as work is accomplished. Measuring the FULL
// contract against costs-to-date reports a ~90% margin on a job that is 10% built,
// which flatters every project until it finishes. Earned revenue is therefore
// % accomplished (from the BOQ / accomplishment report) × contract amount.
//
// hasData requires accomplished > 0: a BOQ whose percentCompletion is all zeros
// (nobody has updated the accomplishment report yet) would otherwise compute 0%
// earned against real spend and scream "losing money" on every young project.
// With no usable accomplishment data there is no BOQ-based estimate at all —
// contract − cost is only "Contract value minus costs" (js/project-finance.js).
//
// status / savedAt describe the SAME document the % comes from, so the label
// can say what the estimate rests on: Draft / For review, and "BOQ last saved"
// (the BOQ keeps no separate progress date — any save refreshes updatedAt).
function _folderCompletion(boqRaw, folderId) {
  const matches = (boqRaw || []).filter((x) => x.folderId === folderId);
  const doc = matches.slice().sort((a, b) => ((b.costItems && b.costItems.length) || 0) - ((a.costItems && a.costItems.length) || 0))[0] || null;
  if (!doc) return { hasData: false, pct: 0 };
  const ts = doc.updatedAt;
  const savedAt = ts && typeof ts.toDate === "function" ? ts.toDate().toISOString() : (typeof ts === "string" && ts ? ts : null);
  const basis = { status: doc.status || "draft", savedAt };
  const total = boqGrandTotal(doc.costItems);
  const acc = boqAccTotal(doc.costItems);
  if (!(total > 0) || !(acc > 0)) return { hasData: false, pct: 0, ...basis };
  return { hasData: true, pct: Math.max(0, Math.min(acc / total, 1)), boqContract: total, boqAcc: acc, ...basis };
}
// Profit recognised at COMPANY level for one project.
//
// A project with reliable accomplishment data books its earned margin. A project
// WITHOUT it (no BOQ, or accomplishment still at 0%) books NO PROFIT — revenue is
// recognised equal to the cost incurred. This is the standard zero-profit method
// used when the outcome of a contract cannot be estimated reliably; the alternative
// (contract minus cost-to-date) would let every unmeasured job pour imaginary profit
// into the company total, which is exactly the flattery we removed from margins.
//
// A loss, however, is recognised IMMEDIATELY even without accomplishment data: if
// costs already exceed the contract, that money is gone regardless of % complete.
function _recognisedProfit(c) {
  const m = _projMargin(c);
  if (!m.isForecast) return m.profit;
  const overrun = (c.revenue || 0) - _projSpent(c);
  return overrun < 0 ? overrun : 0;
}
// G&A — the cost of running the business, never charged to a job. Rows saved before
// the `scope` column existed are inferred the same way the admin page infers them:
// a folderId means project, otherwise company.
function _companyOverhead(overheadRaw) {
  return (overheadRaw || [])
    .filter((e) => !e.deletedAt && (e.scope ? e.scope === "company" : !e.folderId))
    .reduce((s2, e) => s2 + (Number(e.amount) || 0), 0);
}
function _projEarned(c) {
  const comp = c.completion;
  return comp && comp.hasData ? (c.revenue || 0) * comp.pct : (c.revenue || 0);
}
// The single profit calculation. `isForecast` true = no accomplishment data, so the
// figure assumes the job runs to completion and is NOT an earned margin.
function _projMargin(c) {
  const earned = _projEarned(c);
  const profit = earned - _projSpent(c);
  const comp = c.completion;
  return {
    earned,
    profit,
    pct: earned > 0 ? (profit / earned) * 100 : null,
    isForecast: !(comp && comp.hasData),
    completePct: comp && comp.hasData ? comp.pct * 100 : null
  };
}
// ── OCM allowance ─────────────────────────────────────────────
// The contract PRICES overhead in (OCM, typically 8–12% of a PH BOQ), but
// until now nothing compared that allowance to actual overhead spend.
// folders.ocm_pct (migration 0030) stores what was priced; this turns
// overhead tracking into overhead CONTROL. The comparison always uses
// ALL-TIME overhead — the allowance covers the whole job, so the drill's
// period filter must not shrink the spent side. Returns null when no
// allowance is configured.
function _ocmStatus(contract, ocmPct, overheadSpent) {
  const pct = Number(ocmPct) || 0;
  const rev = Number(contract) || 0;
  if (!(pct > 0) || !(rev > 0)) return null;
  const allowance = rev * pct / 100;
  const spent = Number(overheadSpent) || 0;
  return {
    pct,
    allowance,
    spent,
    usedPct: allowance > 0 ? spent / allowance * 100 : 0,
    remaining: allowance - spent,
    over: spent > allowance
  };
}
function buildProject(folder, childMonths, labor, material, overheadRows) {
  const laborBreakdown = labor.reduce((acc, p) => {
    acc[p.type] = (acc[p.type] || 0) + p.amount;
    acc.total += p.amount;
    // The slice of `liability` that is burden for an INDIRECT worker — it belongs in
    // Overhead, not Labor. Tracked separately so `liability` stays the true total.
    if (p.type === "liability" && p.liabilityFor === "indirect") acc.liabilityIndirect += p.amount;
    return acc;
  }, { direct: 0, indirect: 0, liability: 0, liabilityIndirect: 0, total: 0 });
  const docCounts = material.reduce((acc, e) => {
    if (e.docs.po) acc.po++;
    if (e.docs.dr) acc.dr++;
    if (e.docs.si) acc.si++;
    if (e.docs.pay) acc.pay++;
    return acc;
  }, { po: 0, dr: 0, si: 0, pay: 0 });
  const materialTotal = material.reduce((s, e) => s + e.amount, 0);
  const contractAmount = folder.totalBudget;
  const revenue = Number(contractAmount) || 0;
  const allocated = childMonths.reduce((s, m) => s + m.monthlyBudget, 0);
  // Site operating costs recorded against this folder (soft-deleted rows excluded).
  const overheadExpenses = (overheadRows || [])
    .filter((e) => !e.deletedAt && e.scope !== "company")
    .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  // Labor keeps only the burden of DIRECT workers; an indirect worker's burden moves
  // to Overhead with them. Every peso still lands in exactly one bucket.
  const overheadLabor = laborBreakdown.indirect + laborBreakdown.liabilityIndirect;
  const laborCost = laborBreakdown.direct + (laborBreakdown.liability - laborBreakdown.liabilityIndirect);
  const overhead = overheadLabor + overheadExpenses;
  const spent = laborCost + materialTotal + overhead;
  const _presIds = new Set(childMonths.filter((m) => m.fundingType === "president").map((m) => m.id));
  const coverCost = material.filter((e) => e.coverExpense || _presIds.has(e.projectId)).reduce((s, e) => s + e.amount, 0) + labor.filter((p) => _presIds.has(p.projectId)).reduce((s, p) => s + p.amount, 0);
  return {
    id: folder.id,
    name: folder.name || "Untitled Folder",
    code: shortRef("FLD", folder.id),
    location: folder.description || "",
    // 0134: the target completion date the office typed (days only); the site supervisor's bar reads it.
    targetDate: String(folder.targetEndDate || "").slice(0, 10),
    revenue,
    revenuePaid: spent,
    allocated,
    coverCost,
    labor: laborCost,
    laborBreakdown,
    material: materialTotal,
    overhead,
    overheadBreakdown: { indirectLabor: overheadLabor, expenses: overheadExpenses },
    spent,
    docCounts,
    fee: 0,
    monthsCount: childMonths.length,
    laborCount: labor.length,
    materialCount: material.length
  };
}
function _billNum(s) {
  if (s === null || s === void 0 || s === "") return 0;
  const n = parseFloat(String(s).replace(/,/g, ""));
  return isNaN(n) ? 0 : n;
}
function _billLITotal(li) {
  const qty = _billNum(li.qty);
  const mat = li.materialOverride ? 0 : _billNum(li.materialRate);
  const lab = li.laborOverride ? 0 : _billNum(li.laborRate);
  return qty * (mat + lab);
}
function boqGrandTotal(costItems) {
  return (costItems || []).reduce((s, ci) => s + (ci.subItems || []).reduce((s2, si) => s2 + (si.lineItems || []).reduce((s3, li) => s3 + _billLITotal(li), 0), 0), 0);
}
function boqAccTotal(costItems) {
  return (costItems || []).reduce((s, ci) => s + (ci.subItems || []).reduce((s2, si) => s2 + (si.lineItems || []).reduce((s3, li) => s3 + _billLITotal(li) * (_billNum(li.percentCompletion) / 100), 0), 0), 0);
}
function safePct(n, d) {
  return d > 0 ? n / d * 100 : 0;
}
const COVER_LIMIT = 1e4;
const fmtDate = (s) => {
  const d = /* @__PURE__ */ new Date(s + "T00:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const fmtDateTime = (dateTime) => {
  if (!dateTime) return "\u2014";
  const s = String(dateTime);
  const hasTime = s.includes("T") && s.length > 10;
  const iso = hasTime ? s : s.slice(0, 10) + "T00:00:00";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return s;
  const datePart = d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  if (!hasTime) return datePart;
  const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  return datePart + " \xB7 " + timePart;
};
const dropdownStyle = {
  position: "absolute",
  top: "calc(100% + 6px)",
  right: 0,
  minWidth: 280,
  background: "var(--surface)",
  border: "1px solid var(--hair)",
  borderRadius: 12,
  boxShadow: "var(--shadow-lg)",
  padding: 6,
  zIndex: 50
};
const itemStyle = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "10px 12px",
  width: "100%",
  textAlign: "left",
  borderRadius: 8,
  fontSize: 13,
  color: "var(--ink)"
};
function foldersHealth(folder) {
  if (!(folder.allocated > 0)) return { label: "No budget set", cls: "pc-fld-health-neutral", barClr: "#9CA3AF" };
  const rem = (folder.allocated - _projSpent(folder)) / folder.allocated * 100;
  if (rem <= 0) return { label: "OVER", cls: "pc-fld-health-critical", barClr: "#c0392b" };
  if (rem < 10) return { label: "CRITICAL", cls: "pc-fld-health-critical", barClr: "#c0392b" };
  if (rem < 20) return { label: "WARNING", cls: "pc-fld-health-warning", barClr: "#A86B00" };
  return { label: "HEALTHY", cls: "pc-fld-health-healthy", barClr: "#1A5C3A" };
}
// ── Project completion (migration 0064) ──────────────────────────────
// A folder is FINISHED when it carries a `completedAt` stamp. Presence is the
// whole state — there is deliberately no status enum, because the card already
// has a `status` field ('track' | 'attn' | 'new') derived from spend-vs-budget
// that means something else entirely.
//
// This is a VIEW state and nothing more. It hides a project from the picker and
// the carousel; it moves no money, deletes nothing, and is undone by writing
// null back. Nothing in the money math may ever read it — a completed folder
// still books its Labor / Material / Overhead and still counts in the company
// P&L. tests/folder-completion.test.js fences all of that.
function _fldDone(c) { return !!(c && c.completedAt); }
// What the project picker and the one-at-a-time carousel walk. Finished folders
// leave this list entirely, so "Showing 2 of 22" counts live work only; the
// collapsed "Completed (N)" strip below the card is the way back in.
function _fldActive(cards) { return (cards || []).filter((c) => !_fldDone(c)); }
function _fldFinished(cards) { return (cards || []).filter((c) => _fldDone(c)); }
// "12 Aug 2026", built from LOCAL parts. PH is UTC+8, so toISOString() would
// report a job finished the evening of the 12th as the 11th.
const _FLD_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function _fldDoneOn(c) {
  const v = c && c.completedAt;
  if (!v) return "";
  const d = v.toDate ? v.toDate() : (v instanceof Date ? v : new Date(v));
  if (!d || isNaN(d.getTime())) return "";
  return d.getDate() + " " + _FLD_MON[d.getMonth()] + " " + d.getFullYear();
}
// ── END completion helpers ───────────────────────────────────────────

// ── What a billing period is called ──────────────────────────────────
// A billing period is NOT a calendar month. The client pays when a billing is
// raised and collected — Mobilization, Downpayment, Progress Billing #2, Final
// Payment — so the money arrives on the billing's schedule, not the calendar's.
// Naming one "January 2026" hides which billing it actually is.
//
// `monthlyBudget` is that billing's Fund Allocated: the money actually in hand.
// When a client pays MORE than was requested, the owner raises it to what really
// arrived, and the stored percentages re-split the larger base on their own.
//
// ONE table, read by the overview and the drill alike, so they cannot drift.
const FUNDING_LBLS = { mobilization: "Mobilization", downpayment: "Downpayment", progress: "Progress Billing", final: "Final Payment", president: "Cover Expenses" };
function _pcBillingName(p) {
  const base = FUNDING_LBLS[(p || {}).fundingType] || "Billing Period";
  const n = Number((p || {}).billingNumber) || 0;
  if (p && p.fundingType === "downpayment") return pfDownpaymentName(p);   // js/project-finance.js
  return p && p.fundingType === "progress" && n > 0 ? base + " #" + n : base;
}
// The month/year the billing was raised — context under the name, never the name.
function _pcBillingWhen(p) { return (((p || {}).month || "") + " " + ((p || {}).year || "")).trim(); }
function FoldersGrid({ folders, foldersRaw, monthsRaw, payrollRaw, expensesRaw, overheadRaw, boqRaw, onPickFolder, inboxByFolder }) {
  const _ibx = inboxByFolder || {};
  const [openCards, setOpenCards] = React.useState({});
  const rc = React.createElement;
  const [current, setCurrent] = React.useState(null);
  const [comboOpen, setComboOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [panelOpen, setPanelOpen] = React.useState(false);
  // The "Completed (N)" strip is collapsed by default — finished work is out
  // of the way until asked for.
  const [doneOpen, setDoneOpen] = React.useState(false);
  // The year switch (js/year-view.js): redraw, and let go of the project picked by its place in the list.
  const [, setYearSeen] = React.useState(0);
  React.useEffect(() => window.YearView ? window.YearView.onChange((y) => { setCurrent(null); setYearSeen(y); }) : void 0, []);
  const comboRef = React.useRef(null);
  React.useEffect(() => {
    if (!comboOpen) return;
    const onDoc = (e) => { if (comboRef.current && !comboRef.current.contains(e.target)) setComboOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [comboOpen]);
  const openCreate = _pcMoneyAction(() => window.openExpModal && window.openExpModal("createFolderModal"));
  const openEdit = (id, ev) => {
    if (ev) ev.stopPropagation();
    if (!_staff()) window.openEditFolderModal && window.openEditFolderModal(id);
  };
  const openDelete = (id, ev) => {
    if (ev) ev.stopPropagation();
    window.confirmDeleteFolder && window.confirmDeleteFolder(id);
  };
  // Mark finished / re-open (migration 0064). Reversible and non-destructive:
  // the write is a timestamp, and undoing it writes null back.
  const openComplete = (id, ev) => {
    if (ev) ev.stopPropagation();
    window.confirmCompleteFolder && window.confirmCompleteFolder(id);
  };
  const openReopen = (id, ev) => {
    if (ev) ev.stopPropagation();
    window.confirmReopenFolder && window.confirmReopenFolder(id);
  };
  // One "today" for every card, so the BOQ age is read the same way across the grid.
  const _fgToday = new Date();
  const cards = folders.map((f) => {
    const childMonths = monthsRaw.filter((m) => m.folderId === f.id).map(mapMonthlyProject);
    const childIds = new Set(childMonths.map((m) => m.id));
    const labor = payrollRaw.filter((p) => childIds.has(p.projectId)).map(mapPayrollDoc);
    const material = expensesRaw.filter((e) => childIds.has(e.projectId) || !e.projectId && e.folderId === f.id).map(mapExpenseDoc);
    const _raw = foldersRaw.find((x) => x.id === f.id) || {};
    const ovhd = (overheadRaw || []).filter((e) => e.folderId === f.id);
    const built = buildProject(_raw, childMonths, labor, material, ovhd);
    built.completion = _folderCompletion(boqRaw, f.id);
    built.pv = pfProfitView({ contract: built.revenue, spent: _projSpent(built), completion: built.completion, today: _fgToday });
    const h = foldersHealth(built);
    const spent = _projSpent(built);
    const spentPct = built.allocated > 0 ? Math.min(spent / built.allocated * 100, 100) : 0;
    const remaining = built.allocated - spent;
    const periodCount = childMonths.length;
    let status = "track";
    if (periodCount === 0 && spent === 0) status = "new";
    else if (remaining < 0 || (built.coverCost || 0) > COVER_LIMIT) status = "attn";
    let note = "";
    if (status === "attn") {
      note = remaining < 0
        ? "This project is over budget by ₱" + peso(Math.abs(remaining)) + ". Review the latest cost summary before approving payouts."
        : "Cover expenses exceed ₱" + peso(COVER_LIMIT) + " this billing period. Review the latest cost summary before approving payouts.";
    }
    return { ...built, h, spent, spentPct, remaining, periodCount, status, note, createdAt: _raw.createdAt, startDate: _raw.startDate, completedAt: _raw.completedAt };
  });
  const _fldMs = (t) => t && t.toMillis ? t.toMillis() : (t && t.seconds ? t.seconds * 1000 : 0);
  cards.sort((a, b) => _fldMs(b.createdAt) - _fldMs(a.createdAt));
  // Finished projects (migration 0064) leave the picker, the arrows and the
  // count — `liveCards` is what all three walk, so "Showing 2 of 22" is a count
  // of LIVE work. They are reached again through the "Completed" strip below the
  // panel. `cards` stays the full set: completion is a view state and must never
  // narrow anything that adds up money.
  // The year switch narrows only these drawn lists; each project's figures stay whole.
  const _yv = window.YearView;
  const _yrStart = (c) => _yv.earliest(c.startDate, c.createdAt);
  const _inYear = _yv ? _yv.split(cards, _yrStart, (c) => c.completedAt) : { shown: cards, hidden: [] };
  const _yrNote = _yv ? _yv.note(_inYear, "project", "projects") : "";
  const liveCards = _fldActive(_inYear.shown);
  const doneCards = _fldFinished(_inYear.shown);
  // Remember the last-selected project across reloads. The very first load (no
  // saved choice yet) still shows "Select a project"; after that it restores.
  // Indexes are into `liveCards`, the same list the arrows step through — a
  // saved id that has since been completed simply no longer matches.
  const _restoredRef = React.useRef(false);
  React.useEffect(() => {
    if (_restoredRef.current || !liveCards.length) return;
    _restoredRef.current = true;
    try {
      const saved = localStorage.getItem("pcfSelectedFolder");
      if (saved) { const i = liveCards.findIndex((c) => c.id === saved); if (i >= 0) setCurrent(i); }
    } catch (e) {}
  });
  React.useEffect(() => {
    try {
      if (current !== null && liveCards[current]) localStorage.setItem("pcfSelectedFolder", liveCards[current].id);
    } catch (e) {}
  }, [current]);
  const runHealthCheck = () => {
    if (typeof window.aiHealthCheck !== "function") return;
    window.aiHealthCheck(liveCards.map((c) => ({
      id: c.id,
      name: c.name,
      location: c.location,
      revenue: c.revenue,
      allocated: c.allocated,
      spent: _projSpent(c),
      overhead: c.overhead || 0,
      remaining: c.remaining,
      coverCost: c.coverCost,
      statusLabel: c.h.label,
      spentPct: c.spentPct,
      periodCount: c.periodCount,
      // Earned-revenue view, so the briefing doesn't reason from a contract-vs-cost
      // margin that flatters every unfinished job.
      percentComplete: _projMargin(c).completePct,
      // contract − cost is NOT profit: it travels under its own name.
      contractLessCost: (Number(c.revenue) || 0) - _projSpent(c),
      // The BOQ-based ESTIMATE, with what it rests on, so the briefing never
      // calls a draft or stale estimate earned.
      boqProfit: c.pv.boq.profitCents == null ? null : c.pv.boq.profitCents / 100,
      boqMarginPct: c.pv.boq.marginPct,
      boqCurrent: !!c.pv.boq.basis.current,
      boqBadges: c.pv.boq.available ? c.pv.boq.basis.badges : []
    })), COVER_LIMIT);
  };
  const _spentOf = (c) => _projSpent(c);
  // Earned margin (percentage-of-completion), not contract-vs-cost-to-date.
  const _over = cards.filter((c) => c.remaining < 0);
  const _negM = cards.filter((c) => c.remaining >= 0 && (((Number(c.revenue) || 0) > 0 && _spentOf(c) > (Number(c.revenue) || 0))
    || (c.pv.boq.available && c.pv.boq.profitCents < 0)));
  const _noBud = cards.filter((c) => (c.allocated || 0) <= 0 && _spentOf(c) > 0);
  const _near = cards.filter((c) => c.allocated > 0 && c.remaining >= 0 && c.remaining < c.allocated * 0.15);
  const _cover = cards.filter((c) => c.coverCost > COVER_LIMIT && c.remaining >= 0);
  const _lowM = cards.filter((c) => c.remaining >= 0 && c.pv.boq.available && c.pv.boq.basis.current
    && c.pv.boq.marginPct !== null && c.pv.boq.marginPct >= 0 && c.pv.boq.marginPct < 10);
  const _n = (arr) => arr.length + " project" + (arr.length > 1 ? "s" : "");
  const _more = (arr) => arr.length > 1 ? " and " + (arr.length - 1) + " more" : "";
  let _hcKind = "ok", _hcTitle = "All clear:", _hcMsg = "All " + cards.length + " projects are healthy and within budget.";
  if (_over.length) {
    _hcKind = "risk";
    _hcTitle = "Action needed:";
    _hcMsg = _n(_over) + " over budget \u2014 " + _over[0].name + " by \u20B1" + peso(Math.abs(_over[0].remaining)) + _more(_over) + ".";
  } else if (_negM.length) {
    _hcKind = "risk";
    _hcTitle = "Action needed:";
    _hcMsg = _n(_negM) + " showing a loss (BOQ-based estimate, or cost above the contract) \u2014 " + _negM[0].name + _more(_negM) + ".";
  } else if (_noBud.length) {
    _hcKind = "warn";
    _hcTitle = "Needs attention:";
    _hcMsg = _n(_noBud) + " spending with no budget set \u2014 " + _noBud[0].name + _more(_noBud) + ".";
  } else if (_near.length) {
    _hcKind = "warn";
    _hcTitle = "Needs attention:";
    _hcMsg = _n(_near) + " near the budget limit \u2014 " + _near[0].name + _more(_near) + ".";
  } else if (_cover.length) {
    _hcKind = "warn";
    _hcTitle = "Needs attention:";
    _hcMsg = _n(_cover) + " with cover expenses over \u20B1" + peso(COVER_LIMIT) + " \u2014 " + _cover[0].name + _more(_cover) + ".";
  } else if (_lowM.length) {
    _hcKind = "warn";
    _hcTitle = "Needs attention:";
    _hcMsg = _n(_lowM) + " with a low BOQ-based margin \u2014 " + _lowM[0].name + _more(_lowM) + ".";
  }
  const _hcIconSvg = {
    ok: /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M22 11.08V12a10 10 0 1 1-5.93-9.14" }), /* @__PURE__ */ React.createElement("polyline", { points: "22 4 12 14.01 9 11.01" })),
    warn: /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "9", x2: "12", y2: "13" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "17", x2: "12.01", y2: "17" })),
    risk: /* @__PURE__ */ React.createElement("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("polygon", { points: "7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "8", x2: "12", y2: "12" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "16", x2: "12.01", y2: "16" }))
  };
  const header = rc("header", { className: "pcf-head" }, rc("div", null, rc("p", { className: "pcf-eyebrow" }, "Project Control"), rc("h1", { className: "pcf-title" }, "Project Folders"), rc("p", { className: "pcf-sub" }, "Select a project to manage its budget, billing periods, labor and materials.")), !_staff() && rc("button", { className: "pcf-btn-primary", onClick: openCreate }, rc("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" }, rc("line", { x1: 12, y1: 5, x2: 12, y2: 19 }), rc("line", { x1: 5, y1: 12, x2: 19, y2: 12 })), " New Project Folder"));
  if (!folders.length) {
    return /* @__PURE__ */ React.createElement(React.Fragment, null, header, /* @__PURE__ */ React.createElement("section", { className: "pc-folders-empty" }, /* @__PURE__ */ React.createElement("div", { className: "pc-folders-empty-icon" }, "\u{1F4C1}"), /* @__PURE__ */ React.createElement("h3", { className: "pc-folders-empty-title" }, "No project folders yet"), /* @__PURE__ */ React.createElement("p", { className: "pc-folders-empty-sub" }, "Create your first project folder to start tracking budgets, billing periods, and expenses."), /* @__PURE__ */ React.createElement("button", { className: "pc-btn-primary", onClick: openCreate, style: { marginTop: 12 } }, "+ New Project Folder")));
  }
  return (() => {
    const hasSel = current !== null && current >= 0 && current < liveCards.length;
    const idx = hasSel ? current : -1;
    const c = hasSel ? liveCards[idx] : null;
    const STATUS = { track: { cls: "st-track", label: "On track" }, attn: { cls: "st-attn", label: "Needs attention" }, "new": { cls: "st-new", label: "Not started" } };
    const st = c ? (STATUS[c.status] || STATUS.track) : STATUS.track;
    const DOT = { track: "#3D8A63", attn: "#C9871A", "new": "#B8B2A8" };
    const q = query.trim().toLowerCase();
    const filtered = liveCards.map((cc, i) => ({ cc, i })).filter((o) => !q || o.cc.name.toLowerCase().includes(q) || (o.cc.location && o.cc.location.toLowerCase().includes(q)));
    const SEGN = 6;
    const segs = c ? Array.from({ length: SEGN }, (_, i) => rc("span", { key: i, className: "pcf-seg" + (i < c.periodCount ? " on" : "") })) : [];
    const cur = (v) => v > 0 ? rc(React.Fragment, null, rc("span", { className: "pcf-cur" }, "₱"), peso(v)) : rc("span", { style: { color: "#908A81" } }, "—");
    const pinSvg = rc("svg", { viewBox: "0 0 24 24", width: 14, height: 14, fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" }, rc("path", { d: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z" }), rc("circle", { cx: 12, cy: 10, r: 2.5 }));
    const warnSvg = rc("svg", { viewBox: "0 0 24 24", width: 17, height: 17, fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" }, rc("path", { d: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" }), rc("line", { x1: 12, y1: 9, x2: 12, y2: 13 }), rc("line", { x1: 12, y1: 17, x2: 12.01, y2: 17 }));
    const chevSvg = rc("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("polyline", { points: "6 9 12 15 18 9" }));
    // ── Project list: recently opened first ──
    const comboItem = (o) => rc("button", { key: o.cc.id, className: "pcf-combo-item" + (o.i === idx ? " selected" : ""), onClick: () => { setCurrent(o.i); setComboOpen(false); setQuery(""); } },
      rc("span", { className: "pcf-ci-dot", style: { background: DOT[o.cc.status] || "#B8B2A8" } }),
      rc("span", { style: { minWidth: 0 } }, rc("span", { className: "pcf-ci-name" }, o.cc.name), rc("span", { className: "pcf-ci-meta" }, (o.cc.location ? o.cc.location + " · " : "") + (o.cc.periodCount === 1 ? "1 billing period" : o.cc.periodCount + " billing periods"))),
      _inboxCountBadge(_ibx[o.cc.id], { marginLeft: "auto" }),
      o.i === idx ? rc("span", { className: "pcf-ci-check" }, "✓") : null
    );
    // Folders opened recently float to the top, in the order they were opened.
    // Intersecting with `filtered` is what keeps a stale id out: an id that no
    // longer matches a visible project simply drops out of both lists.
    const _rank = /* @__PURE__ */ new Map(_pcRecentIds().map((id, i) => [id, i]));
    const _recentOnes = filtered.filter((o) => _rank.has(o.cc.id)).sort((a, b) => _rank.get(a.cc.id) - _rank.get(b.cc.id));
    const _restOnes = filtered.filter((o) => !_rank.has(o.cc.id));
    const _groupLbl = (t) => rc("div", { key: "g_" + t, className: "pcf-combo-group" }, t);
    // While searching, the headings would label a list the user is already
    // narrowing by hand — the recency order still applies, just unlabelled.
    const _comboSections = !_recentOnes.length
      ? filtered.map(comboItem)
      : q
      ? [..._recentOnes.map(comboItem), ..._restOnes.map(comboItem)]
      : [
          _groupLbl("Recently opened"),
          ..._recentOnes.map(comboItem),
          ...(_restOnes.length ? [_groupLbl("All projects"), ..._restOnes.map(comboItem)] : [])
        ];
    return rc(React.Fragment, null,
      header,
      rc("div", { className: "pcf-switch" },
        rc("div", { className: "pcf-combo" + (comboOpen ? " open" : ""), ref: comboRef },
          rc("button", { className: "pcf-combo-btn", onClick: () => setComboOpen((o) => !o) },
            rc("span", { className: "pcf-combo-icon" }, Ico.bldg),
            rc("span", { className: "pcf-combo-label" }, rc("span", { className: "pcf-combo-cap" }, "Active project"), rc("span", { className: "pcf-combo-name", style: c ? void 0 : { color: "#908A81", fontStyle: "italic" } }, c ? c.name : "Select a project…")),
            c ? _inboxCountBadge(_ibx[c.id], { marginRight: 6 }) : null,
            rc("span", { className: "pcf-combo-chev" }, chevSvg)
          ),
          comboOpen && rc("div", { className: "pcf-combo-pop" },
            rc("div", { className: "pcf-combo-search" },
              rc("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" }, rc("circle", { cx: 11, cy: 11, r: 7 }), rc("line", { x1: 21, y1: 21, x2: 16.65, y2: 16.65 })),
              rc("input", { type: "text", placeholder: "Search projects…", value: query, autoFocus: true, onChange: (e) => setQuery(e.target.value) })
            ),
            rc("div", { className: "pcf-combo-list" },
              filtered.length === 0
                ? rc("div", { className: "pcf-combo-empty" }, "No projects match.")
                : _comboSections)
          )
        ),
        rc("div", { className: "pcf-stepper" },
          rc("button", { className: "pcf-step-btn", title: "Previous", onClick: () => setCurrent(hasSel ? (idx - 1 + liveCards.length) % liveCards.length : liveCards.length - 1) }, rc("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("polyline", { points: "15 18 9 12 15 6" }))),
          rc("button", { className: "pcf-step-btn", title: "Next", onClick: () => setCurrent(hasSel ? (idx + 1) % liveCards.length : 0) }, rc("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("polyline", { points: "9 18 15 12 9 6" })))
        )
      ),
      rc("p", { className: "pcf-count" }, hasSel ? rc(React.Fragment, null, "Showing ", rc("b", null, idx + 1), " of ", rc("b", null, liveCards.length), " projects · use the selector or arrows to switch") : rc(React.Fragment, null, rc("b", null, liveCards.length), " projects · choose one from the selector or arrows above")),
      !c && rc("section", { className: "pcf-panel pcf-empty" }, rc("h3", null, liveCards.length || !_yv ? "No project selected" : "No projects in " + _yv.year() + " yet"), rc("p", null, "Choose a project from the selector or arrows above to view its budget, billing periods, labor and materials.")),
      c && rc("section", { className: "pcf-panel" },
        rc("div", { className: "pcf-panel-head" },
          rc("div", { className: "pcf-ph-left" },
            rc("h2", { className: "pcf-ph-title", style: { display: "flex", alignItems: "center", gap: 10 } }, c.name, _inboxCountBadge(_ibx[c.id]), rc("span", { className: "pc-help-tip tip-down", "data-tip": "This is a project folder. It holds all billing periods, labor costs, material costs, and documents for one construction project. Click 'Open Project' to manage it.", onClick: (e) => e.stopPropagation() }, "?")),
            rc("div", { className: "pcf-ph-loc" + (c.location ? "" : " muted") }, pinSvg, c.location || "No location set"),
            rc("div", null, rc("span", { className: "pcf-status-chip " + st.cls }, rc("span", { className: "pcf-dot" }), st.label), _yv && _yv.fromTag(_yrStart(c)) ? rc("span", { className: "pcf-status-chip st-new", style: { marginLeft: 6 } }, _yv.fromTag(_yrStart(c))) : null)
          ),
          rc("div", { className: "pcf-ph-actions" },
            rc("button", { className: "pcf-act-btn", title: panelOpen ? "Collapse details" : "Expand details", onClick: () => setPanelOpen((o) => !o), style: { transition: "transform .15s ease", transform: panelOpen ? "rotate(180deg)" : "rotate(0deg)" } }, rc("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("polyline", { points: "6 9 12 15 18 9" }))),
            !_staff() && rc("button", { className: "pcf-act-btn", title: "AI budget summary", onClick: () => window.aiSummarizeFolder && window.aiSummarizeFolder({ name: c.name, location: c.location, revenue: c.revenue, allocated: c.allocated, labor: c.labor, material: c.material, overhead: c.overhead || 0, coverCost: c.coverCost, remaining: c.remaining, additionalWorks: foldersRaw.some((x) => x.parentFolderId === c.id), spentPct: c.spentPct, periodCount: c.periodCount, statusLabel: st.label }) }, Ico.sparkles),
            !_staff() && rc("button", { className: "pcf-act-btn", title: "Edit folder", onClick: () => openEdit(c.id) }, Ico.pencil),
            !_staff() && rc("button", { className: "pcf-act-btn", title: "Mark project complete", onClick: () => openComplete(c.id) }, Ico.checkCircle),
            rc("button", { className: "pcf-act-btn danger", title: "Delete folder", onClick: () => openDelete(c.id) }, Ico.trash)
          )
        ),
        panelOpen && !_staff() && rc("div", { className: "pcf-stats" },
          rc("div", { className: "pcf-stat" }, rc("div", { className: "pcf-stat-label" }, "Contract Budget"), rc("div", { className: "pcf-stat-value" }, _staff() ? rc("span", { style: { color: "#908A81" } }, "—") : cur(c.revenue))),
          rc("div", { className: "pcf-stat" }, rc("div", { className: "pcf-stat-label" }, "Billing Periods"), rc("div", { className: "pcf-stat-value" }, c.periodCount), rc("div", { className: "pcf-stat-note" }, (c.periodCount === 1 ? "1 period" : c.periodCount + " periods") + " recorded")),
          rc("div", { className: "pcf-stat" }, rc("div", { className: "pcf-stat-label" }, "Labor"), rc("div", { className: "pcf-stat-value" }, _staff() ? rc("span", { style: { color: "#908A81" } }, "—") : cur(c.labor))),
          rc("div", { className: "pcf-stat" }, rc("div", { className: "pcf-stat-label" }, "Materials"), rc("div", { className: "pcf-stat-value" }, _staff() ? rc("span", { style: { color: "#908A81" } }, "—") : cur(c.material)))
        ),
        panelOpen && rc("div", { className: "pcf-periods" },
          rc("div", { className: "pcf-periods-top" }, rc("span", { className: "pcf-periods-label" }, "Billing periods"), rc("span", { className: "pcf-periods-count" }, c.periodCount > 0 ? c.periodCount + " of " + SEGN + " recorded" : "None yet")),
          c.periodCount > 0 ? rc("div", { className: "pcf-seg-row" }, segs) : rc("p", { className: "pcf-periods-empty" }, "No billing periods recorded. Add the first period to begin tracking labor and materials.")
        ),
        panelOpen && !_staff() && c.status === "attn" && c.note ? rc("div", { className: "pcf-attn" }, warnSvg, rc("div", null, rc("b", null, "Needs attention. "), c.note)) : null,
        rc("div", { className: "pcf-panel-foot" },
          rc("span", { className: "pcf-foot-meta" }, "Folder " + String(idx + 1).padStart(2, "0") + " of " + liveCards.length),
          rc("button", { className: "pcf-open-btn", onClick: () => onPickFolder(c.id) }, "Open Project ", rc("svg", { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("line", { x1: 5, y1: 12, x2: 19, y2: 12 }), rc("polyline", { points: "12 5 19 12 12 19" })))
        )
      ),
      // ── Completed projects (migration 0064) ──────────────────────
      // Finished work is out of the picker and the arrows; this collapsed
      // strip is the only way back to it, so it renders whenever any exist —
      // hiding a project must never mean losing it.
      doneCards.length > 0 && rc("section", { className: "pcf-done" },
        rc("button", {
          className: "pcf-done-head" + (doneOpen ? " open" : ""),
          "aria-expanded": doneOpen,
          onClick: () => setDoneOpen((o) => !o)
        },
          rc("span", { className: "pcf-done-icon" }, Ico.checkCircle),
          rc("span", { className: "pcf-done-title" }, "Completed"),
          rc("span", { className: "pcf-done-count" }, doneCards.length),
          rc("span", { className: "pcf-done-chev" }, chevSvg)
        ),
        doneOpen && rc("div", { className: "pcf-done-list" },
          doneCards.map((d) => rc("div", { key: d.id, className: "pcf-done-row" },
            rc("button", { className: "pcf-done-open", onClick: () => onPickFolder(d.id) },
              rc("span", { className: "pcf-done-name" }, d.name),
              rc("span", { className: "pcf-done-meta" },
                (d.location ? d.location + " · " : "") +
                (_fldDoneOn(d) ? "Completed " + _fldDoneOn(d) : "Completed"))
            ),
            !_staff() && rc("button", {
              className: "pcf-act-btn",
              title: "Re-open project",
              onClick: (ev) => openReopen(d.id, ev)
            }, Ico.undo)
          ))
        )
      ),
      _yrNote ? rc("div", { dangerouslySetInnerHTML: { __html: _yrNote } }) : null
    );
  })();
  // ── Company P&L ────────────────────────────────────────────────
  const _measured = cards.filter((c) => c.pv.boq.available).length;
  const _unconfirmed = cards.filter((c) => c.pv.boq.available && !c.pv.boq.basis.current).length;
  const _grossProfit = cards.reduce((s2, c) => s2 + _recognisedProfit(c), 0);
  const _coOverhead = _companyOverhead(overheadRaw);
  const _netProfit = _grossProfit - _coOverhead;
  const _pnlCell = (lbl, val, sub2, tone) => rc("div", { style: { flex: "1 1 180px", minWidth: 160 } },
    rc("div", { style: { font: "600 10.5px 'IBM Plex Sans'", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-light)", marginBottom: 6 } }, lbl),
    rc("div", { style: { font: "700 20px 'IBM Plex Sans'", color: tone === "neg" ? "#c0392b" : (tone === "pos" ? "#1A5C3A" : "var(--ink)") } }, "\u20B1 " + peso(val)),
    sub2 ? rc("div", { style: { font: "400 11px 'IBM Plex Sans'", color: "var(--text-light)", marginTop: 3 } }, sub2) : null);
  const _pnlStrip = rc("div", { style: { border: "1px solid #e7e6e2", borderRadius: 14, background: "#fff", padding: "18px 20px", marginBottom: 14 } },
    rc("div", { style: { font: "600 13px 'IBM Plex Sans'", marginBottom: 14, display: "flex", alignItems: "center", gap: 8 } },
      "Company profit estimate \xB7 BOQ-based",
      rc("span", { className: "pc-help-tip", "data-tip": "BOQ-based estimates across all projects (BOQ-earned revenue \u2212 cost), minus company overhead (office rent, admin, software). An estimate, not recognized profit: there is no accounting source. Projects with no BOQ progress book nothing yet \u2014 only losses, if their costs already exceed the contract." }, "?")),
    rc("div", { style: { display: "flex", flexWrap: "wrap", gap: 18 } },
      _pnlCell("BOQ-based estimate \xB7 all projects", _grossProfit, _measured + " of " + cards.length + " projects measured by BOQ \xB7 " + _unconfirmed + " draft or stale", _grossProfit < 0 ? "neg" : null),
      _pnlCell("Company Overhead", _coOverhead, "G&A \xB7 not charged to any job", null),
      _pnlCell("After company overhead", _netProfit, "BOQ-based estimate \u2212 company overhead", _netProfit < 0 ? "neg" : "pos")),
    _measured < cards.length ? rc("div", { style: { font: "400 11.5px 'IBM Plex Sans'", color: "var(--text-light)", marginTop: 12, paddingTop: 12, borderTop: "1px solid #f0efec" } },
      (cards.length - _measured) + " project" + (cards.length - _measured === 1 ? " has" : "s have") + " no BOQ progress yet, so they book nothing here (losses are still counted). Update their BOQ progress to see their contribution.") : null);

  return /* @__PURE__ */ React.createElement(React.Fragment, null, header, !_staff() && /* @__PURE__ */ React.createElement("button", { className: "pc-reminder pc-reminder-" + _hcKind, onClick: runHealthCheck, title: "Click for the full AI briefing" }, /* @__PURE__ */ React.createElement("span", { className: "pc-reminder-icon" }, _hcIconSvg[_hcKind]), /* @__PURE__ */ React.createElement("span", { className: "pc-reminder-text" }, /* @__PURE__ */ React.createElement("strong", null, _hcTitle), " ", _hcMsg), /* @__PURE__ */ React.createElement("span", { className: "pc-reminder-cta" }, "View details \u2192")), /* @__PURE__ */ !_staff() && _pnlStrip, /* @__PURE__ */ React.createElement("div", { className: "pc-fld-grid" }, cards.map((c) => /* @__PURE__ */ React.createElement("div", { key: c.id, className: "pc-fld-card-wrap" }, /* @__PURE__ */ React.createElement("button", { className: "pc-fld-card", onClick: () => onPickFolder(c.id) }, /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-head" }, /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-name", style: { display: "flex", alignItems: "center", gap: 8 } }, c.name, /* @__PURE__ */ React.createElement("span", { className: "pc-help-tip", "data-tip": "This is a project folder. It holds all billing periods, labor costs, material costs, and documents for one construction project. Click ‘Open Project’ to manage it.", onClick: (e) => e.stopPropagation() }, "?"), /* @__PURE__ */ React.createElement("span", { className: "pc-flow-expand", role: "button", "aria-label": openCards[c.id] ? "Collapse" : "Expand", onClick: (e) => { e.stopPropagation(); setOpenCards((s) => ({ ...s, [c.id]: !s[c.id] })); }, style: { cursor: "pointer", display: "inline-flex", alignItems: "center", color: "var(--brand-green)", transition: "transform .15s ease", transform: openCards[c.id] ? "rotate(180deg)" : "rotate(0deg)" } }, /* @__PURE__ */ React.createElement("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("polyline", { points: "6 9 12 15 18 9" })))), c.location && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-loc" }, c.location)), openCards[c.id] && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-stats" }, !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-stat" }, /* @__PURE__ */ React.createElement("span", { className: "lbl" }, "Total Contract"), "            ", /* @__PURE__ */ React.createElement("span", { className: "val" }, "\u20B1 ", peso(c.revenue))), !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-stat" }, /* @__PURE__ */ React.createElement("span", { className: "lbl" }, "Total Fund Allocated"), "      ", /* @__PURE__ */ React.createElement("span", { className: "val" }, "\u20B1 ", peso(c.allocated))), !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-stat" }, /* @__PURE__ */ React.createElement("span", { className: "lbl" }, "Current Fund Spent"), "        ", /* @__PURE__ */ React.createElement("span", { className: "val pc-fld-stat-accent" }, "\u20B1 ", peso(_projSpent(c)))), !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-stat" }, /* @__PURE__ */ React.createElement("span", { className: "lbl" }, "Cover Expenses"), "            ", /* @__PURE__ */ React.createElement("span", { className: "val" + (c.coverCost > COVER_LIMIT ? " pc-fld-stat-warn" : "") }, "\u20B1 ", peso(c.coverCost))), !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-stat" }, /* @__PURE__ */ React.createElement("span", { className: "lbl" }, PF_LABELS.totalRemaining), "                 ", /* @__PURE__ */ React.createElement("span", { className: "val " + (c.remaining >= 0 ? "pc-fld-stat-accent" : "pc-fld-stat-warn") }, pfPeso(pfCents(c.remaining))))), openCards[c.id] && !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-health" }, /* @__PURE__ */ React.createElement("span", { className: "pc-fld-health-badge " + c.h.cls }, c.h.label), /* @__PURE__ */ React.createElement("span", { className: "pc-fld-card-pct" }, c.spentPct.toFixed(1), "%")), openCards[c.id] && !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-progress" }, /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-progress-fill", style: { width: c.spentPct + "%", background: c.h.barClr } })), /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-meta" }, c.periodCount, " billing period", c.periodCount !== 1 ? "s" : ""), /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-cta" }, "Open Project ", /* @__PURE__ */ React.createElement("span", { style: { marginLeft: 6 } }, "\u2192"))), /* @__PURE__ */ React.createElement("div", { className: "pc-fld-card-actions" }, !_staff() && /* @__PURE__ */ React.createElement("button", { className: "pc-row-icon", title: "AI budget summary", onClick: (e) => {
    e.stopPropagation();
    window.aiSummarizeFolder && window.aiSummarizeFolder({ name: c.name, location: c.location, revenue: c.revenue, allocated: c.allocated, labor: c.labor, material: c.material, overhead: c.overhead || 0, coverCost: c.coverCost, remaining: c.remaining, spentPct: c.spentPct, periodCount: c.periodCount, statusLabel: c.h.label });
  } }, Ico.sparkles), !_staff() && /* @__PURE__ */ React.createElement("button", { className: "pc-row-icon", title: "Edit folder", onClick: (e) => openEdit(c.id, e) }, Ico.pencil), /* @__PURE__ */ React.createElement("button", { className: "pc-row-icon pc-row-icon-danger", title: "Delete folder", onClick: (e) => openDelete(c.id, e) }, Ico.trash))))));
}
function PageHead({ project, projects, onSelectProject, period, onPeriod, onBackToGrid, parentFolder, inboxByFolder, additionalWorksTotal, periodCount, allocationSummary, finance }) {
  const _ibx = inboxByFolder || {};
  const [open, setOpen] = React.useState(false);
  const [pOpen, setPOpen] = React.useState(false);
  const PERIODS = ["This Month", "Last 30 days", "Quarter to Date", "Year to Date", "All Time"];
  // Print Summary — every figure is settled here by the same helpers the screen
  // uses (_projSpent / _projMargin), so the printed page can't disagree with it.
  // print-utils.js only lays it out; it does no arithmetic of its own.
  const printSummary = () => {
    if (_staff() || typeof window.dacsPrintProjectCostSummary !== "function") return;
    const lb = project.laborBreakdown || {};
    const ob = project.overheadBreakdown || {};
    const dc = project.docCounts || {};
    const m = _projMargin(project);
    window.dacsPrintProjectCostSummary({
      name: project.name, code: project.code, location: project.location,
      printedAt: new Date().toLocaleString("en-PH", { year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }),
      contract: project.revenue || 0,
      labor: project.labor || 0, material: project.material || 0, overhead: project.overhead || 0,
      spent: _projSpent(project),
      laborDirect: lb.direct || 0, laborLiability: lb.liability || 0,
      materialCount: project.materialCount || 0,
      docsAttached: (dc.po || 0) + (dc.dr || 0) + (dc.si || 0) + (dc.pay || 0),
      docsExpected: (project.materialCount || 0) * 4,
      overheadIndirect: ob.indirectLabor || 0, overheadExpenses: ob.expenses || 0,
      earned: m.earned, profit: m.profit, marginPct: m.pct,
      isForecast: m.isForecast, completePct: m.completePct,
      allocated: project.allocated || 0, coverCost: project.coverCost || 0,
      periodCount: periodCount || 0, additionalWorks: additionalWorksTotal || 0,
      // The SAME finance view the screen shows (spec 2026-11-14 §3.2): the print
      // labels profit identically and, under a date filter, prints the
      // cumulative figures as "All Time only", exactly like the screen.
      periodLabel: period || "All Time",
      finance: finance || { allTime: period == null || period === "All Time", remaining: null,
        profit: pfProfitView({ contract: project.revenue, spent: _projSpent(project), completion: project.completion, today: new Date(), period }) },
      ...(window.currentUserRole === "owner" && allocationSummary ? { allocationSummary } : {})
    });
  };
  return /* @__PURE__ */ React.createElement("header", { className: "pc-head" }, /* @__PURE__ */ React.createElement("div", { className: "pc-head-eyebrow" }, (parentFolder ? /* @__PURE__ */ React.createElement("button", { className: "pc-head-back", onClick: () => onSelectProject(parentFolder.id), title: "Back to " + parentFolder.name }, "\u2190 Back to " + parentFolder.name) : (onBackToGrid && /* @__PURE__ */ React.createElement("button", { className: "pc-head-back", onClick: onBackToGrid, title: "Go back to All Folders" }, "\u2190 All Folders"))), /* @__PURE__ */ React.createElement("span", null, "Project Control")), /* @__PURE__ */ React.createElement("div", { className: "pc-head-main" }, /* @__PURE__ */ React.createElement("h1", { className: "pc-head-title" }, project.name), /* @__PURE__ */ React.createElement("div", { className: "pc-head-controls" }, /* @__PURE__ */ React.createElement("div", { style: { position: "relative" } }, /* @__PURE__ */ React.createElement("button", { className: "pc-pill", onClick: () => setOpen((o) => !o) }, Ico.folder, /* @__PURE__ */ React.createElement("span", { className: "pc-pill-val" }, project.name), Ico.chevron), open && /* @__PURE__ */ React.createElement("div", { className: "dropdown", style: dropdownStyle }, projects.map((p) => /* @__PURE__ */ React.createElement(
    "button",
    {
      key: p.id,
      className: "dropdown-item",
      style: { ...itemStyle, fontWeight: p.id === project.id ? 600 : 500 },
      onClick: () => {
        onSelectProject(p.id);
        setOpen(false);
      }
    },
    /* @__PURE__ */ React.createElement("span", null, p.name),
    _inboxCountBadge(_ibx[p.id], { marginLeft: "auto" }),
    /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11, color: "var(--ink-3)", marginLeft: _ibx[p.id] ? 8 : "auto" } }, p.code)
  )))), /* @__PURE__ */ React.createElement("div", { style: { position: "relative" } }, /* @__PURE__ */ React.createElement("button", { className: "pc-pill", onClick: () => setPOpen((o) => !o) }, Ico.calendar, /* @__PURE__ */ React.createElement("span", { className: "pc-pill-val" }, period), Ico.chevron), pOpen && /* @__PURE__ */ React.createElement("div", { className: "dropdown", style: dropdownStyle }, PERIODS.map((p) => /* @__PURE__ */ React.createElement(
    "button",
    {
      key: p,
      className: "dropdown-item",
      style: itemStyle,
      onClick: () => {
        onPeriod(p);
        setPOpen(false);
      }
    },
    p
  )))), _staff() ? null : /* @__PURE__ */ React.createElement("button", { className: "pc-btn-ghost", onClick: printSummary, title: "Print this project's cost summary" }, Ico.download, " Print Summary"), !_staff() && /* @__PURE__ */ React.createElement(
    "button",
    {
      className: "pc-row-icon",
      title: "Edit folder",
      onClick: _pcMoneyAction(() => window.openEditFolderModal && window.openEditFolderModal(project.id))
    },
    Ico.pencil
  ), /* @__PURE__ */ React.createElement(
    "button",
    {
      className: "pc-row-icon pc-row-icon-danger",
      title: "Delete folder",
      onClick: () => window.confirmDeleteFolder && window.confirmDeleteFolder(project.id)
    },
    Ico.trash
  ))), /* @__PURE__ */ React.createElement("div", { className: "pc-head-sub" }, /* @__PURE__ */ React.createElement("span", { className: "pc-code" }, project.code), project.location && /* @__PURE__ */ React.createElement("span", null, project.location), project.targetDate && /* @__PURE__ */ React.createElement("span", { className: "pc-target" }, "Target " + _pcDayLabel(project.targetDate))));
}
// 'YYYY-MM-DD' → '15 Feb 2027' (a day, no clock: no time-zone shift). 0134.
function _pcDayLabel(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return "";
  return Number(m[3]) + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1] + " " + m[1];
}
function ExpenseInboxMount({ folderId, label, kind }) {
  React.useEffect(() => {
    if (_staff()) return;
    const fn = kind === "labor" ? window.expenseInboxRenderPortalLabor : kind === "material" ? window.expenseInboxRenderPortalMaterial : kind === "overhead" ? window.expenseInboxRenderPortalOverhead : window.expenseInboxRenderPortal;
    if (fn) fn(folderId, label);
  }, [folderId, label, kind]);
  if (_staff()) return null; // Receipt previews and inline encoding contain amounts.
  const id = kind === "labor" ? "eiPanelPortalLabor" : kind === "material" ? "eiPanelPortalMaterial" : kind === "overhead" ? "eiPanelPortalOverhead" : "eiPanelPortal";
  return /* @__PURE__ */ React.createElement("div", { id });
}
// Staff-only now: the owner/admin figures live in ProjectLedger. This is the
// staff Cover status: company-fronted project costs are already part of Spent.
function KPIStrip({ project }) {
  if (_staff()) {
    const _cv = project.coverCost || 0;
    const _isOver = _cv > COVER_LIMIT;
    return React.createElement("div", { className: "pc-sm-contract" + (_isOver ? " pc-sm-contract--danger" : ""), style: { borderRadius: 14, marginBottom: 12 } },
      React.createElement("div", { className: "pc-sm-contract-text" },
        React.createElement("div", { className: "pc-sm-contract-lbl" }, "Cover Expenses"),
        React.createElement("div", { className: "pc-sm-contract-sub" }, "Company-fronted project costs · included in Spent")
      ),
      React.createElement("div", { className: "pc-sm-hero-figures" },
        React.createElement("div", { className: "pc-sm-hero-margin" },
          React.createElement("div", { className: "pc-sm-hero-margin-val", style: _isOver ? { color: "#fca5a5" } : {} }, _isOver ? "OVER LIMIT" : "OK"),
          React.createElement("div", { className: "pc-sm-hero-margin-lbl" }, _isOver ? "Review cover spending" : "Within limit")
        )
      )
    );
  }
  return null;
}
// ── Receipt Mark ─────────────────────────────────────────────────────
// The one mark for pending Expense-Inbox receipts. Styling lives in
// css/admin-renovation.css (.rm / .rm-count / .rm-label); this only picks
// the size. Design: "Mark Features.dc.html" → 1a "Solid signal".
// The inbox glyph replaces the old 📥 emoji so it renders identically
// on every OS and inherits the mark's colour.
function _rmIcon() {
  return /* @__PURE__ */ React.createElement(
    "svg",
    { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
    /* @__PURE__ */ React.createElement("polyline", { points: "22 12 16 12 14 15 10 15 8 12 2 12" }),
    /* @__PURE__ */ React.createElement("path", { d: "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" })
  );
}
// kind: "count" (bare number) | "label" (icon + text). sm = tighter scale.
// Pulses once whenever the number goes UP — i.e. a receipt just arrived.
function ReceiptMark({ n, kind, sm, suffix, style }) {
  const prev = React.useRef(n);
  const [pulse, setPulse] = React.useState(false);
  React.useEffect(() => {
    const rose = n > prev.current;
    prev.current = n;
    if (!rose) return;
    setPulse(true);
    const t = setTimeout(() => setPulse(false), 1900);
    return () => clearTimeout(t);
  }, [n]);
  if (!n) return null;
  const cls = "rm rm-" + (kind === "label" ? "label" : "count") + (sm ? " rm-sm" : "") + (pulse ? " rm-new" : "");
  return /* @__PURE__ */ React.createElement(
    "span",
    { className: cls, title: n + " receipt" + (n === 1 ? "" : "s") + " waiting in the Expense Inbox", style },
    kind === "label" ? _rmIcon() : null,
    suffix ? n + " " + suffix : String(n)
  );
}
// Cost cards (Labor / Material / Overhead) — icon + count, tight scale.
function _flowInboxBadge(n) {
  return /* @__PURE__ */ React.createElement(ReceiptMark, { n, kind: "label", sm: true, style: { marginLeft: 8 } });
}
// Project pickers (folder combo item, topbar switcher, active-project card).
function _inboxCountBadge(n, extraStyle) {
  return /* @__PURE__ */ React.createElement(ReceiptMark, { n, kind: "count", style: extraStyle });
}
// ── Project Control overview ─────────────────────────────────────────
// The page reads as one column, each block answering the next question:
//
//   ProjectLedger   what the job is worth, what it cost, what is left (the profit box)
//   NeedsAction     what waits on the owner, each with its button
//   CostBudget      where the money went, and whether it still fits the budget
//   BillingBudgets  the same money, billing by billing: every peso spent is in one row
//   OtherPages      Recent entries, Additional Works, the BOQ
//
// Nothing below repeats the profit box. Staff (currentUserRole === 'staff') see no peso, no budget and no share of
// the contract anywhere on the page; budgets and the Target Margin Reserve are owner-only (pfBillingTable is built for no one else).
function _pcInboxTotal(inboxPending) {
  return Object.values(inboxPending || {}).reduce((sum, v) => sum + (Number(v) || 0), 0);
}
function ProjectLedger({ project, inboxPending, finance }) {
  const h = React.createElement;
  // Design "Profit ledger redesign" → 1b "Two bars" (14 Nov 2026). The hero
  // uses the design's short labels; the bars, the warning row and the footer
  // keep the approved Financial MVP names (owner decisions, same day). The
  // hero carries the headline, the estimate's margin and the cost —
  // cost is stated ONCE, there. Under it, two bars show how much of the
  // contract and of the client's fund that cost has used, and one footer line
  // carries the rest. The eye folds the bars and the footer; it starts open.
  const [figsOpen, setFigsOpen] = React.useState(true);
  if (!project) return null;
  const staff = _staff();
  const owner = window.currentUserRole === "owner";
  const cash = (v) => pfPeso(pfCents(v));
  const contract = Number(project.revenue) || 0;
  const spent = _projSpent(project);
  const receipts = _pcInboxTotal(inboxPending);
  // Staff never see a profit figure, so they never see the banner: they keep
  // the white row, with the receipts only. No share of the contract (owner,
  // 24 Dec 2026): with the pesos they enter in Labor and Materials, it would
  // give them the contract value.
  if (staff) {
    const cells = [
      { lbl: "Needs action", val: receipts + " receipt" + (receipts === 1 ? "" : "s"), note: receipts ? "need encoding" : "No receipts waiting", tone: receipts ? "warn" : "ok" }
    ];
    return h("section", { className: "pc-ledger", "aria-labelledby": "pc-ledger-title" },
      h("h2", { id: "pc-ledger-title", className: "visually-hidden" }, "Project ledger"),
      h("div", { className: "pc-ledger-grid" }, cells.map((c) =>
        h("div", { key: c.lbl, className: "pc-ledger-cell pc-ledger-cell--" + (c.tone || "neutral") },
          h("span", { className: "lbl" }, c.lbl),
          h("span", { className: "val" }, c.val),
          h("span", { className: "note" }, c.note)))));
  }
  // Every label and figure below comes from js/project-finance.js (spec
  // 2026-11-14 §3.2). Earned − Spent is a BOQ-based ESTIMATE: it leads only
  // while the BOQ is approved and current; otherwise the headline is "Profit
  // not confirmed", the hero's figure reads "—", and the estimate sits in a
  // warning row under the hero. Recognized Project Profit is Unavailable —
  // there is no accounting source.
  const f = finance || { profit: pfProfitView({ contract, spent, completion: project.completion, today: new Date() }), remaining: null, allTime: true };
  const allTime = f.allTime !== false;
  const pv = f.profit;
  const hl = pv.headline;
  const boq = pv.boq;
  const basis = boq.basis;
  const isLoss = hl.kind === "boq" && hl.cents < 0;
  const unconfirmed = hl.kind !== "boq";
  // The hero speaks design 1b's short labels (owner decision, 14 Nov 2026):
  // "Profit Estimate" over "BOQ 90.1% done · saved 14 Nov 2026", then
  // Profit (Loss) · Margin · Cost. The full names and the save note stay one
  // hover away; prints, reports and AI payloads keep PF_LABELS' wording.
  // What the estimate rests on is said once, under the headline: its
  // warnings, the BOQ % and when the BOQ was last saved. With no BOQ
  // progress, or under a date filter, the headline's reasons say why.
  const showBasis = boq.available && hl.kind !== "allTimeOnly";
  const dated = showBasis && !basis.isUndated;
  const basisText = showBasis ? "BOQ " + basis.completePct.toFixed(1) + "% done"
    + (dated ? " · saved " + basis.savedText.replace(PF_LABELS.boqSaved + " ", "") : "") : hl.reasons.join(" · ");
  const basisTitle = dated ? basis.savedText + ". " + PF_LABELS.boqSaveNote : void 0;
  const heroBadges = showBasis && unconfirmed ? basis.badges : [];
  const heroTitle = hl.kind === "boq" ? "Profit Estimate" : hl.label;
  const heroStats = [
    { lbl: hl.kind === "boq" ? (hl.cents < 0 ? "Loss" : "Profit") : "Estimate", val: hl.cents == null ? "—" : pfPeso(hl.cents),
      title: hl.kind === "boq" ? PF_LABELS.boqEstimate + ": BOQ-earned revenue − Actual Cost" : null },
    { lbl: "Margin", val: hl.kind === "boq" ? pfPct(boq.marginPct) : "—", title: hl.kind === "boq" ? "Of BOQ-earned revenue" : null },
    { lbl: "Cost", val: cash(spent), title: "Actual Cost: Labor + Material + Overhead" }
  ];
  // A Draft / For review / Stale / undated estimate is not the headline, but
  // it is still shown — named, with its margin, under the hero (option A).
  const estimateRow = unconfirmed && boq.available && boq.profitCents != null ? {
    val: pfPeso(boq.profitCents),
    meta: (boq.marginPct != null ? pfPct(boq.marginPct) + " of BOQ-earned revenue · " : "") + "not confirmed",
    danger: boq.profitCents < 0
  } : null;
  // The two bars. Contract and Fund Allocated are what the bars measure
  // against; Actual Cost (in the hero) is what fills them. A bar's share and
  // its remaining figure are cumulative, so under a date filter they read "All
  // Time only" and no bar is drawn — never all-time money against filtered cost.
  const remaining = f.remaining;
  const allocated = Number(project.allocated) || 0;
  const clcCents = pv.contractLessCost.cents;
  const totalCents = remaining ? remaining.totalCents : null;
  const bars = [
    { key: "contract", lbl: "Total Contract", base: contract, baseNote: contract > 0 ? "What the client agreed to pay" : "No contract value set",
      leftLbl: pv.contractLessCost.label, leftTitle: "What is left of the contract after cost so far — not profit",
      leftVal: !allTime || clcCents == null ? PF_LABELS.allTimeOnly : pfPeso(clcCents),
      tone: allTime && clcCents != null && clcCents < 0 ? "danger" : "", of: "of contract" },
    { key: "fund", lbl: "Fund Allocated", base: allocated, baseNote: "Client-funded periods only",
      leftLbl: PF_LABELS.totalRemaining, leftTitle: "Fund Allocated − Actual Cost · the Target Margin Reserve is included",
      leftVal: !remaining ? PF_LABELS.unavailable : !allTime || totalCents == null ? PF_LABELS.allTimeOnly : pfPeso(totalCents),
      tone: remaining && allTime && totalCents != null ? (totalCents < 0 ? "danger" : "ok") : "", of: "of the fund" }
  ];
  // The footer line. Operating allocation remaining is owner-only. Cover money
  // is already inside Actual Cost — a subset, never a fourth bucket — so it is
  // reported here, never added on top.
  const missing = remaining ? remaining.missing : 0;
  const operatingVal = !remaining ? PF_LABELS.unavailable
    : !allTime ? PF_LABELS.allTimeOnly
    : remaining.incomplete ? PF_LABELS.incomplete + " — " + missing + " billing period" + (missing === 1 ? " has" : "s have") + " no allocation"
    : pfPeso(remaining.operatingCents);
  const cover = Number(project.coverCost) || 0;
  const coverOver = cover > COVER_LIMIT;
  const foot = [
    owner ? { key: "operating", lbl: PF_LABELS.operatingRemaining, val: operatingVal,
      title: "Direct + Indirect budget − Actual Cost · the reserve is left out",
      tone: remaining && allTime && !remaining.incomplete ? (remaining.operatingCents < 0 ? "danger" : "ok") : "" } : null,
    { key: "cover", lbl: "Cover Expenses", val: cash(cover), tone: coverOver ? "danger" : "",
      badge: coverOver ? "Over ₱" + COVER_LIMIT.toLocaleString("en-PH") : null, sub: "already counted in Actual Cost",
      title: "Company-fronted · already counted in Actual Cost" },
    pv.projected ? { key: "projected", lbl: pv.projected.label, val: pv.projected.text } : null,
    { key: "recognized", lbl: pv.recognized.label, val: pv.recognized.text, title: pv.recognized.note, end: true }
  ].filter(Boolean);
  const heroBg = isLoss ? "linear-gradient(135deg, #b00020 0%, #d64545 100%)"
    : unconfirmed ? "linear-gradient(135deg, #3f4652 0%, #5d6573 100%)" : void 0;
  return h("section", { className: "pc-ledger", "aria-labelledby": "pc-ledger-title" },
    h("h2", { id: "pc-ledger-title", className: "visually-hidden" }, "Project ledger"),
    h("div", {
      className: "pc-sm-contract pc-ledger-hero" + (unconfirmed ? " pc-ledger-hero--unconfirmed" : ""),
      style: heroBg ? { background: heroBg } : void 0
    },
      h("div", { className: "pc-sm-contract-text" },
        h("div", { className: "pc-sm-contract-lbl" }, heroTitle),
        h("div", { className: "pc-sm-contract-sub pc-ledger-basis", title: basisTitle },
          heroBadges.map((b) => h("span", { key: b, className: "pc-ledger-badge" }, "⚠ " + b)),
          h("span", null, basisText))),
      h("div", { className: "pc-ledger-hero-stats" }, heroStats.map((s) =>
        h("div", { key: s.lbl, className: "pc-ledger-hero-stat", title: s.title || void 0 },
          h("span", { className: "lbl" }, s.lbl),
          h("span", { className: "val" }, s.val)))),
      h("button", {
        type: "button",
        className: "pc-eye-toggle",
        "aria-expanded": figsOpen,
        "aria-controls": "pc-ledger-figures",
        "aria-label": figsOpen ? "Hide figures" : "Show figures",
        title: "Show or hide the figures",
        onClick: (e) => { e.stopPropagation(); setFigsOpen((o) => !o); }
      }, _pcEye(figsOpen, 15), figsOpen ? "Hide" : "Show")),
    estimateRow ? h("div", { className: "pc-ledger-estimate" + (estimateRow.danger ? " pc-ledger-estimate--danger" : "") },
      h("span", { className: "lbl" }, "⚠ " + boq.label),
      h("span", { className: "val" }, estimateRow.val),
      h("span", { className: "meta" }, estimateRow.meta)) : null,
    figsOpen ? h("div", { id: "pc-ledger-figures" },
      h("div", { className: "pc-ledger-bars" }, bars.map((b) => {
        const pct = allTime && b.base > 0 ? spent / b.base * 100 : null;
        const over = pct != null && pct > 100;
        return h("div", { key: b.key, className: "pc-ledger-bar" },
          h("div", { className: "pc-ledger-bar-top", title: b.baseNote },
            h("span", { className: "lbl" }, b.lbl),
            h("span", { className: "val" }, cash(b.base))),
          pct != null ? h("div", {
            className: "pc-ledger-track", role: "meter", "aria-label": "Actual Cost against " + b.lbl,
            "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.min(100, Math.round(pct * 10) / 10),
            "aria-valuetext": pct.toFixed(1) + "% " + b.of + " used"
          }, h("div", { className: "pc-ledger-fill" + (over ? " pc-ledger-fill--over" : ""), style: { width: Math.min(100, Math.max(0, pct)) + "%" } })) : null,
          h("div", { className: "pc-ledger-bar-foot" },
            pct != null ? h("span", { className: "used" + (over ? " used--over" : "") }, "Actual Cost " + pct.toFixed(1) + "%") : null,
            h("span", { className: "left" + (b.tone ? " left--" + b.tone : ""), title: b.leftTitle },
              h("span", { className: "left-lbl" }, b.leftLbl),
              h("strong", null, b.leftVal))));
      })),
      h("div", { className: "pc-ledger-foot" }, foot.map((it) =>
        h("span", { key: it.key, className: "pc-ledger-foot-item" + (it.tone ? " pc-ledger-foot-item--" + it.tone : "") + (it.end ? " pc-ledger-foot-item--end" : ""), title: it.title || void 0 },
          h("span", { className: "lbl" }, it.lbl),
          h("strong", null, it.val),
          it.badge ? h("span", { className: "pc-over-badge" }, it.badge) : null,
          it.sub ? h("span", { className: "sub" }, "· " + it.sub) : null)))) : null);
}
// ── Cost and budget: a project's first page below the profit box ─────
// Spec docs/superpowers/specs/2026-12-24-cost-budget-redesign-design.md. In order: things to do, where the money
// went, the budget of each billing, other pages. On this page a RING is a share of the contract and a BAR is a
// budget used, never the other way round.
//
// `table` is pfBillingTable's model (js/project-finance.js). It is null for everyone but the owner, and that alone
// hides every budget, the reserve and the billing table. Staff also get no peso and no share of the contract: with
// the pesos they see in the Materials and Labor lists, the share would give them the contract value.
const PC_STATUS = {
  healthy: ["On track", "ok"], advisory: ["Getting close", "warn"], high: ["Almost used up", "warn"], over: ["Over budget", "over"],
  none: ["No budget set", "quiet"], needs: ["Needs a billing", "warn"], company: ["Company paid", "quiet"]
};
const _cbgPeso = (cents) => (cents < 0 ? "−" : "") + "₱\u00a0" + peso(Math.abs(cents) / 100);
const _cbgN = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
// Never "100% used" while a peso is left, nor "100%" once it is over.
const _cbgUsed = (pct) => (pct < 100 ? Math.min(99, Math.round(pct)) : pct > 100 ? Math.max(101, Math.round(pct)) : 100) + "%";
const _cbgLeft = (cents) => _cbgPeso(Math.abs(cents)) + (cents < 0 ? " over" : " left");
const _cbgTone = (status) => (PC_STATUS[status] || ["", "quiet"])[1];
function _cbgPill(status) {
  return PC_STATUS[status] ? React.createElement("span", { className: "cbg-pill cbg-pill--" + _cbgTone(status) }, PC_STATUS[status][0]) : null;
}
function _cbgIcon(paths, size) {
  return React.createElement("svg", { width: size || 18, height: size || 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, paths.map((d) => React.createElement("path", { key: d, d })));
}
const _CBG_ICONS = {
  labor: ["M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0", "M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6", "M16 4.8a3.5 3.5 0 0 1 0 6.4", "M18 14.4c2.1.8 3.5 2.8 3.5 5.6"],
  material: ["M12 3l8 4.5v9L12 21l-8-4.5v-9z", "M4 7.5l8 4.5 8-4.5", "M12 12v9"],
  overhead: ["M5 7.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z", "M9 7.5V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2", "M3 13h18"],
  todo: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M12 7v6", "M12 16.5v.01"],
  done: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0", "M8 12.5l2.7 2.7L16 9.5"],
  list: ["M8 6h12", "M8 12h12", "M8 18h12", "M4 6v.01", "M4 12v.01", "M4 18v.01"],
  billings: ["M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M16 2v4", "M8 2v4", "M3 10h18"],
  extra: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0", "M12 8v8", "M8 12h8"],
  boq: ["M4 20V10", "M10 20V4", "M16 20v-7", "M3 20h18"],
  next: ["M9 5l7 7-7 7"],
  down: ["M5 9l7 7 7-7"]
};
// The Expense Inbox sits at the bottom of the page, closed: open it and go to it.
function _pcOpenInbox() {
  const box = document.getElementById("eiPanelPortal");
  if (!box) return;
  const closed = box.querySelector('[aria-expanded="false"]');
  if (closed && typeof window._eiToggleCollapse === "function") window._eiToggleCollapse("eiPanelPortal");
  const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  const head = box.querySelector("[aria-expanded]");
  if (head) head.focus({ preventScroll: true });
}
// What waits on the owner, each with the button that fixes it. A billing with no money or no split yet is the normal
// state (work runs ahead of the client's payment), and so is a project with no BOQ: neither is ever listed.
function NeedsAction({ table, inboxPending, onOpen, isAdditionalWorks }) {
  const h = React.createElement;
  if (_staff()) return null;
  const receipts = _pcInboxTotal(inboxPending);
  // Additional Works have no billing to put overhead into; a project with no billing at all has none either.
  const loose = table && table.hasBillings && !isAdditionalWorks ? table.overhead : { rows: 0, cents: 0 };
  const items = [];
  if (receipts) items.push({
    key: "receipts", task: "enter " + _cbgN(receipts, "waiting receipt"),
    note: "Each one becomes a cost on this project once it is entered.", cta: "Open the inbox", act: _pcOpenInbox
  });
  if (loose.rows && loose.cents) items.push({
    key: "overhead", task: "put " + _cbgN(loose.rows, "overhead entry", "overhead entries") + " in a billing",
    note: loose.rows === 1
      ? "It is " + _cbgPeso(loose.cents) + ". It is in the total, but not in any billing's budget yet."
      : "They add up to " + _cbgPeso(loose.cents) + ". They are in the total, but not in any billing's budget yet.",
    cta: "Show the entries", act: () => onOpen("overhead")
  });
  if (!items.length) return h("section", { className: "cbg-todo cbg-todo--ok", "aria-label": "Things to do" },
    _cbgIcon(_CBG_ICONS.done, 24),
    // The overhead entries follow the dates picked, so a date filter must not say the whole project is caught up.
    table && !table.allTime ? h("p", null, h("strong", null, "Nothing to do in these dates."), " Choose All Time to check the whole project.")
      : h("p", null, h("strong", null, "All caught up."), " Nothing needs you on this project right now."));
  const line = (it, title) => h("div", { key: it.key, className: "cbg-task" },
    h("div", { className: "cbg-task-text" }, title, h("p", null, it.note)),
    h("button", { type: "button", className: "cbg-go", onClick: it.act }, it.cta));
  const count = _cbgN(items.length, "thing") + " to do";
  return h("section", { className: "cbg-todo", "aria-label": "Things to do" },
    _cbgIcon(_CBG_ICONS.todo, 24),
    h("div", { className: "cbg-tasks" }, items.length === 1
      ? line(items[0], h("h3", null, count + ": " + items[0].task))
      : [h("h3", { key: "count" }, count), ...items.map((it) => line(it, h("h4", null, it.task[0].toUpperCase() + it.task.slice(1))))]));
}
function _pcAllocationSummary(project, periods, payroll, expenses, overhead, allocationMap, folderIds, today) {
  if (window.currentUserRole !== "owner" || !project) return null;
  const folders = new Set(folderIds || [project.id]);
  const scopedPeriods = (periods || []).filter(p => folders.has(p.folderId));
  let legacyCount = 0;
  const views = scopedPeriods.filter(p => p.fundingType !== "president").map(p => {
    const actual = _pcActualsForPeriod(p, payroll, expenses, overhead);
    const view = pcPeriodAllocationView(p.monthlyBudget, (allocationMap || {})[p.id], actual.directActual, actual.indirectActual);
    if (!view) legacyCount++;
    return view;
  });
  // Invalid or stale period links are unallocated too; never consume another job's envelope.
  const unallocated = (overhead || []).filter(e => !e.deletedAt && e.scope !== "company" && folders.has(e.folderId)
    && !scopedPeriods.some(p => p.id === e.billingPeriodId && p.folderId === e.folderId))
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  // The plan-vs-actual variance is shown only against a CURRENT BOQ-based
  // estimate (approved, dated, saved within 30 days): comparing the reserve
  // with a draft or stale estimate — or with no estimate — is not a finding.
  const margin = _projMargin(project);
  const basis = pfBoqBasis(project.completion, today || new Date());
  const profitBasis = !basis.hasProgress ? "none" : basis.current ? "current" : "unconfirmed";
  return { ...pcProjectAllocationRollup(views, unallocated, margin.profit, profitBasis !== "current"),
    legacyCount, configuredCount: views.filter(Boolean).length, profitBasis, boqBadges: basis.badges };
}
// Every profit and allocation-remaining figure for one project, built ONCE per
// render (spec 2026-11-14 §3.2–3.3) and handed to the hero, the cost card, the
// print and the billing periods so they cannot disagree. `periods` = the months
// of the project AND its Additional Works children; `allocationMap` is null for
// non-owners (operating remaining is owner-only). Cumulative figures are null
// ("All Time only") under any date filter but All Time.
function _pcFinance(project, opts) {
  if (!project) return null;
  const o = opts || {};
  const allTime = o.period == null || o.period === "All Time";
  const spent = _projSpent(project);
  return {
    allTime,
    profit: pfProfitView({ contract: project.revenue, spent, completion: project.completion, today: o.today || new Date(), period: o.period, forecast: o.forecast }),
    remaining: pfAllocationRemaining({ periods: o.periods || [], allocationMap: o.allocationMap || null, spentCents: pfCents(spent), allTime })
  };
}
// The billing-period card's status words — plain words since the 14 Dec 2026
// redesign, the same ones PC_STATUS uses — but the BANDS behind them come
// from pcAllocationStatus() like everywhere else: a second hardcoded threshold
// table here is exactly how the dashboard drifts from the reports.
const PC_PERIOD_BANDS = {
  healthy:    { label: "On track",          cls: "pc-fld-health-healthy",  color: "#1A5C3A" },
  advisory:   { label: "Getting close",     cls: "pc-fld-health-warning",  color: "#A86B00" },
  high:       { label: "Almost used up",    cls: "pc-fld-health-warning",  color: "#A86B00" },
  over:       { label: "Over budget",       cls: "pc-fld-health-critical", color: "#c0392b" },
  unbudgeted: { label: "No budget set",     cls: "pc-fld-health-warning",  color: "#A86B00" },
  empty:      { label: "Nothing spent yet", cls: "pc-fld-health-neutral",  color: "#D5DDD7" }
};
// ── Where the money went ─────────────────────────────────────────────
// Labor and Materials share ONE budget (Direct), so one bar sits under the pair; Overhead has its own (Indirect).
// The page never compares part of the money: a date filter reads "All Time only", and billings with money but no
// split read "Incomplete" — the profit box's rule.
function CostBudget({ project, table, finance, materialTx, inboxPending, onOpen, isAdditionalWorks }) {
  const h = React.createElement;
  if (!project) return null;
  const staff = _staff();
  const ib = inboxPending || {}, lb = project.laborBreakdown || {}, ob = project.overheadBreakdown || {};
  // One purchase split across billings is one purchase, as on the Materials screen (expense-split-rows.js).
  const bought = typeof window.expGroupSplitRows === "function" ? window.expGroupSplitRows(materialTx || [], "name") : materialTx || [];
  const files = bought.reduce((n, e) => n + ["po", "dr", "si", "pay"].filter((k) => (e.docs || {})[k]).length, 0);
  const contract = pfCents(project.revenue);
  const pay = (label, value) => ({ label, value: _cbgPeso(pfCents(value)), none: !pfCents(value) });
  const cards = [
    {
      id: "labor", title: "Labor", sub: "Pay for everyone on this site", see: "See labor", cents: pfCents(project.labor), inbox: ib.labor,
      // Contributions of support staff are in Overhead, beside their pay, so the two lines add up to Labor.
      lines: staff ? [] : [pay("Work pay", lb.direct), pay("Government contributions", (Number(lb.liability) || 0) - (Number(lb.liabilityIndirect) || 0))]
    },
    {
      id: "material", title: "Materials", sub: "Everything bought for this site", see: "See materials", cents: pfCents(project.material), inbox: ib.material,
      // Counts, not money: staff see them too.
      lines: [{ label: "Purchases", value: String(bought.length), none: !bought.length },
        bought.length ? { label: "Receipt files attached", value: files + " of " + bought.length * 4, none: !files } : null].filter(Boolean)
    },
    {
      id: "overhead", title: "Overhead", sub: "Supervision, utilities, permits, fuel", see: "See overhead", cents: pfCents(project.overhead), inbox: ib.overhead,
      lines: staff ? [] : [pay("Site running costs", ob.expenses), pay("Support staff pay", ob.indirectLabor)]
    }
  ];
  const ring = (c) => {
    if (staff || !(contract > 0)) return null;
    const pct = c.cents / contract * 100, size = 2 * Math.PI * 22.5;
    const text = Math.abs(pct) >= 100 ? Math.round(pct) + "%" : pct.toFixed(1) + "%";
    const circle = (cls, more) => h("circle", { key: cls, className: cls, cx: 25, cy: 25, r: 22.5, ...more });
    return h("div", { className: "cbg-ring", role: "img", "aria-label": text + " of the contract" },
      h("div", { className: "cbg-ring-face" },
        h("svg", { width: 50, height: 50, viewBox: "0 0 50 50", fill: "none", strokeWidth: 5, "aria-hidden": "true" },
          circle("track"), circle("fill", { transform: "rotate(-90 25 25)", strokeDasharray: (Math.max(0, Math.min(pct, 100)) / 100 * size).toFixed(1) + " " + size.toFixed(1) })),
        h("span", null, text)),
      h("span", { className: "cbg-ring-of" }, "of contract"));
  };
  const card = (c) => h("div", { key: c.id, className: "cbg-card cbg-" + c.id },
    h("div", { className: "cbg-card-top" },
      h("div", { className: "cbg-card-main" },
        h("div", { className: "cbg-card-id" },
          h("span", { className: "cbg-ico" }, _cbgIcon(_CBG_ICONS[c.id])),
          h("div", null, h("h4", null, c.title, _flowInboxBadge(c.inbox)), h("p", null, c.sub))),
        staff ? null : h("div", { className: "cbg-amt" }, _cbgPeso(c.cents))),
      ring(c)),
    c.lines.length ? h("dl", null, c.lines.map((l) => h("div", { key: l.label }, h("dt", null, l.label), h("dd", { className: l.none ? "none" : "" }, l.value)))) : null,
    h("button", { type: "button", className: "cbg-btn cbg-see", onClick: () => onOpen(c.id) }, c.see, _cbgIcon(_CBG_ICONS.next, 16)));

  const spendable = table ? table.directCents + table.indirectCents : 0;
  // No split on this project's own billings = no budget to show. Additional Works opened by themselves keep their
  // billing hidden, so a budget shows only if money was really put in it.
  const budgets = !!table && table.hasSplit && (!isAdditionalWorks || spendable > 0);
  const missing = table ? _cbgN(table.missing, "billing has", "billings have") + " no split yet" : "";
  const strip = (title, name, parts, budgetCents) => {
    if (!budgets) return null;
    // The whole box opens its page: the "See …" button covers it (expenses-mvp.css). On a phone the button covers only
    // the part above, so a strip of one cost opens that page itself; the shared strip is of two pages and opens none.
    const box = parts.length > 1 ? { className: "cbg-strip" } : { className: "cbg-strip cbg-strip--go", onClick: () => onOpen(parts[0].id) };
    const wait = !table.allTime ? PF_LABELS.allTimeOnly : table.missing ? PF_LABELS.incomplete + ": " + missing : budgetCents <= 0 ? "No budget yet. No billing has money in it." : "";
    if (wait) return h("div", box, h("h5", null, title), h("p", null, wait));
    const spentCents = parts.reduce((s, c) => s + c.cents, 0);
    const st = pcAllocationStatus(spentCents, budgetCents), used = _cbgUsed(st.pct);
    return h("div", box,
      h("div", { className: "cbg-strip-top" },
        h("h5", null, title + ": ", h("strong", { className: st.key === "over" ? "over" : "" }, _cbgLeft(budgetCents - spentCents))),
        _cbgPill(st.key)),
      h("div", { className: "cbg-bar", role: "img", "aria-label": used + " of the " + name + " budget is used" },
        st.key === "over" ? h("i", { className: "over", style: { width: "100%" } })
          : parts.map((c) => h("i", { key: c.id, className: "cbg-" + c.id, style: { width: Math.max(0, c.cents / budgetCents * 100) + "%" } }))),
      h("p", null, _cbgPeso(spentCents) + " spent of " + _cbgPeso(budgetCents) + " (" + used + " used)"));
  };

  // The reserve is what the job is planned to earn: never called Profit, and compared only with a BOQ-based
  // estimate that is approved and current. The estimate's own amount stays in the profit box.
  let reserve = null;
  if (budgets) {
    const boq = (finance || _pcFinance(project)).profit.boq, b = boq.basis;
    const doubts = [b.isDraft && "is still a draft", b.isForReview && "is still for review", b.isStale && "was last saved " + b.ageDays + " days ago", b.isUndated && "has no saved date"].filter(Boolean);
    const ahead = boq.profitCents - table.reserveCents;
    const say = !table.allTime ? "Choose All Time to see the budgets."
      : table.missing ? "Some billings have no split yet, so no comparison yet."
      : table.reserveCents <= 0 ? (spendable > 0 ? "Nothing is set aside from these billings." : "No billing has money in it, so no comparison yet.")
      : !b.hasProgress ? PF_LABELS.noBoqProgress + ", so no comparison yet."
      : !b.current ? "The BOQ " + doubts.join(" and ") + ", so no comparison yet."
      : h(React.Fragment, null, ahead === 0 ? "Right on plan" : h("strong", { className: ahead < 0 ? "over" : "ok" }, _cbgPeso(Math.abs(ahead)) + (ahead < 0 ? " short of plan" : " ahead of plan")), ", by the BOQ-based profit estimate.");
    reserve = h("div", { className: "cbg-reserve" },
      h("div", { className: "cbg-reserve-id" }, h("h4", null, "Target Margin Reserve"), h("p", null, "Set aside, not for spending. It is what the job is planned to earn.")),
      h("p", { className: "cbg-reserve-say" }, say),
      !table.allTime || table.missing ? h("div", { className: "cbg-reserve-amt wait" }, !table.allTime ? PF_LABELS.allTimeOnly : PF_LABELS.incomplete)
        : h("div", { className: "cbg-reserve-amt" }, _cbgPeso(table.reserveCents)));
  }
  return h("section", { className: "cbg-sec", "aria-labelledby": "cbg-went" },
    h("h3", { id: "cbg-went" }, "Where the money went"),
    h("div", { className: "cbg-pair" },
      h("div", { className: "cbg-box cbg-box--two" }, h("div", { className: "cbg-cards" }, card(cards[0]), card(cards[1])),
        strip("Labor and materials share one budget", "labor and materials", [cards[0], cards[1]], table ? table.directCents : 0)),
      h("div", { className: "cbg-box" }, h("div", { className: "cbg-cards" }, card(cards[2])),
        strip("Its own budget", "overhead", [cards[2]], table ? table.indirectCents : 0))),
    reserve);
}
// ── Budget of each billing ───────────────────────────────────────────
// Owner only (table is null for everyone else). Named by the billing it is, never by a month: the client pays when a
// billing is raised. Every peso spent is in one row, so Total spent equals Actual Cost in the profit box. Up to 760px
// the rows become cards; the roles keep it a table for a screen reader then.
function BillingBudgets({ table, onOpen, isAdditionalWorks }) {
  const h = React.createElement;
  // A project with no split at all would be a table of blanks; Additional Works keep their billing hidden.
  if (!table || !table.hasSplit || isAdditionalWorks) return null;
  const pct = (s) => s.directPct + "% for labor and materials, " + s.indirectPct + "% for overhead, " + s.targetMarginPct + "% set aside.";
  const intro = !table.split ? "The small line under each name shows its split: labor and materials / overhead / set aside."
    : table.billings === 1 ? "This billing is split " + pct(table.split)
    : "All " + table.billings + " billings are split the same way: " + pct(table.split);
  const names = {
    overhead: (r) => ["Overhead not in any billing", _cbgN(r.count, "entry", "entries")],
    cover: (r) => ["Cover billings", _cbgN(r.count, "billing")],
    coverPurchases: (r) => ["Cover purchases not in any billing", _cbgN(r.count, "purchase")],
    purchases: (r) => ["Purchases not in any billing", _cbgN(r.count, "purchase")],
    additionalWorks: (r) => ["Additional Works", r.count + " added"],
    billing: (r) => [_pcBillingName(r.period), [_pcBillingWhen(r.period),
      !table.split && r.split ? r.split.directPct + " / " + r.split.indirectPct + " / " + r.split.targetMarginPct : ""].filter(Boolean).join(" · ")]
  };
  const phone = (t) => h("span", { className: "cbg-ph" }, t);
  const line = (r) => {
    const [name, sub] = names[r.kind](r), tone = _cbgTone(r.status);
    const budget = r.budgetCents != null ? _cbgPeso(r.budgetCents)
      : r.kind !== "billing" && r.kind !== "additionalWorks" ? "No budget"
      : !table.allTime ? PF_LABELS.allTimeOnly : r.kind === "billing" && !r.split ? "Not set up yet" : "No budget";
    return h("tr", { key: r.key, role: "row", className: r.leftCents == null ? "plain" : "" },
      h("th", { scope: "row", role: "rowheader" }, name, sub ? h("small", null, sub) : null),
      h("td", { role: "cell", className: "can" + (r.budgetCents == null ? " words" : "") }, r.budgetCents != null ? phone("of ") : null, budget),
      h("td", { role: "cell", className: "spent" }, _cbgPeso(r.spentCents), phone(" spent")),
      h("td", { role: "cell", className: "left " + tone }, r.leftCents == null ? "–" : _cbgLeft(r.leftCents)),
      h("td", { role: "cell", className: "how" }, h("div", null,
        r.pct == null ? h("span", { className: "cbg-nobar" })
          : h("div", { className: "cbg-bar", role: "img", "aria-label": _cbgUsed(r.pct) + " of this budget is used" }, h("i", { className: tone, style: { width: Math.min(100, r.pct) + "%" } })),
        _cbgPill(r.status))));
  };
  const total = table.budgetCents != null ? _cbgPeso(table.budgetCents) : table.allTime ? PF_LABELS.incomplete : PF_LABELS.allTimeOnly;
  const heads = [["Billing", ""], ["Can spend", "num"], ["Spent", "num"], ["Left or over", "num"], ["How it is going", "how"]];
  return h("section", { className: "cbg-sec", "aria-labelledby": "cbg-bill" },
    h("div", { className: "cbg-sec-head" },
      h("div", null, h("h3", { id: "cbg-bill" }, "Budget of each billing"), h("p", null, intro)),
      h("button", { type: "button", className: "cbg-btn", onClick: () => onOpen("periods") }, "Manage billings")),
    h("table", { className: "cbg-table", role: "table", "aria-labelledby": "cbg-bill" },
      h("thead", { role: "rowgroup" }, h("tr", { role: "row" }, heads.map(([t, cls]) => h("th", { key: t, scope: "col", role: "columnheader", className: cls }, t)))),
      h("tbody", { role: "rowgroup" }, table.rows.map(line)),
      h("tfoot", { role: "rowgroup" }, h("tr", { role: "row" },
        h("th", { scope: "row", role: "rowheader" }, "Total", phone(" spent")),
        h("td", { role: "cell", className: "can" + (table.budgetCents == null ? " words" : "") }, total),
        h("td", { role: "cell", className: "spent" }, _cbgPeso(table.spentCents)),
        h("td", { role: "cell", className: "left" }), h("td", { role: "cell", className: "how" })))));
}
// ── Other pages for this project ─────────────────────────────────────
// Counts for everyone; the one peso (Additional Works) is hidden from staff. The Billings box is there only when the
// billing table, which has its own button, is not. Recent entries has no page: its box opens the list underneath.
function OtherPages({ table, billing, periodCount, additionalWorksCount, additionalWorksTotal, isAdditionalWorks, laborTx, materialTx, onOpen }) {
  const h = React.createElement;
  const [listOpen, setListOpen] = React.useState(false);
  const staff = _staff();
  const bought = typeof window.expGroupSplitRows === "function" ? window.expGroupSplitRows(materialTx, "name") : materialTx;
  const extra = additionalWorksCount || 0;
  const linked = !!(billing && billing.linked);
  const openBoq = () => {
    if (typeof window.switchView !== "function") return;
    window.switchView("boqBuilder");
    // With no BOQ yet the page opens on its own list: choosing the project there starts a new one.
    if (linked) setTimeout(() => { if (typeof window.boqSelectFolder === "function") window.boqSelectFolder(billing.folderId); }, 80);
  };
  const tiles = [
    { key: "recent", icon: "list", title: "Recent entries", sub: laborTx.length + " labor, " + bought.length + " materials", act: () => setListOpen((o) => !o), list: true },
    !isAdditionalWorks && !(table && table.hasSplit) ? { key: "periods", icon: "billings", title: "Billings", sub: periodCount ? _cbgN(periodCount, "billing") : "None yet", act: () => onOpen("periods") } : null,
    { key: "extra", icon: "extra", title: "Additional Works", sub: (extra ? extra + " added" : "None yet") + (staff ? "" : " (" + _cbgPeso(pfCents(additionalWorksTotal)) + ")"), act: () => onOpen("additionalWorks") },
    { key: "boq", icon: "boq", title: "Accomplishment (BOQ)", sub: linked ? billing.accPct.toFixed(0) + "% of the work billed" : "None yet", act: openBoq }
  ].filter(Boolean);
  return h("section", { className: "cbg-sec", "aria-labelledby": "cbg-more" },
    h("h3", { id: "cbg-more" }, "Other pages for this project"),
    h("div", { className: "cbg-tiles" }, tiles.map((t) => h("button", { key: t.key, type: "button", className: "cbg-tile" + (t.list && listOpen ? " on" : ""), onClick: t.act,
      ...(t.list ? { "aria-expanded": listOpen, "aria-controls": "cbg-recent" } : {}) },
      _cbgIcon(_CBG_ICONS[t.icon], 20),
      h("span", { className: "cbg-tile-text" }, h("strong", null, t.title), h("span", null, t.sub)),
      _cbgIcon(t.list ? _CBG_ICONS.down : _CBG_ICONS.next, 16)))),
    h("div", { id: "cbg-recent", hidden: !listOpen }, listOpen ? h(RecentEntries, { onOpen, laborTx, materialTx }) : null));
}
function AllocationBands({ view }) {
  if (window.currentUserRole !== "owner" || !view) return null;
  const h = React.createElement;
  const labels = { healthy: "Within budget", advisory: "Advisory", high: "High usage", over: "Over budget", unbudgeted: "Unbudgeted", empty: "No spend" };
  const band = (label, budget, actual, remaining, status) => h("div", { key: label, className: "pc-allocation-band pc-allocation-" + status.key },
    h("div", { className: "pc-allocation-band-head" }, h("strong", null, label), h("span", { className: "pc-allocation-status" }, labels[status.key],
      status.pct == null ? "" : " (" + status.pct.toFixed(1) + "%)")),
    h("dl", { className: "pc-allocation-figures" }, [["Budget", budget], ["Actual", actual], ["Remaining", remaining]].map(([name, value]) =>
      h("div", { key: name }, h("dt", null, name), h("dd", null, "\u20B1 ", peso(value))))),
    status.pct != null && h("progress", { max: 100, value: Math.max(0, Math.min(100, status.pct)), "aria-label": label + " budget used", "aria-valuetext": status.pct.toFixed(1) + "% used, " + labels[status.key] }));
  return h("div", { className: "pc-allocation-bands" },
    band("Direct", view.directBudget, view.directActual, view.directRemaining, view.directStatus),
    band("Indirect", view.indirectBudget, view.indirectActual, view.indirectRemaining, view.indirectStatus),
    h("div", { className: "pc-allocation-reserve" },
      h("div", null, h("strong", null, "Target Margin Reserve"), h("span", { className: "pc-allocation-note" }, "Planning only")),
      h("strong", null, "\u20B1 ", peso(view.targetMarginReserve)),
      view.reserveAtRisk > 0 && h("div", { className: "pc-allocation-risk" }, "Reserve at Risk: \u20B1 ", peso(view.reserveAtRisk))));
}
function AllocationHistory({ periodId, periodLabel, adjustments, onClose }) {
  const h = React.createElement;
  const dialog = React.useRef(null);
  React.useEffect(() => {
    const element = dialog.current;
    if (!element || window.currentUserRole !== "owner") return;
    const opener = document.activeElement;
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);
  if (window.currentUserRole !== "owner") return null;
  const asDate = value => value && typeof value.toDate === "function" ? value.toDate() : new Date(value || 0);
  const rows = (adjustments || []).filter(a => a.projectId === periodId)
    .slice().sort((a, b) => asDate(b.createdAt) - asDate(a.createdAt));
  // No old percentages means this row CONFIGURED the envelopes rather than changing them —
  // before it the period read "Allocation not configured", which is never back-filled.
  const split = (row, prefix) => row[prefix + "DirectPct"] == null ? null : {
    direct: row[prefix + "DirectPct"], indirect: row[prefix + "IndirectPct"], margin: row[prefix + "TargetMarginPct"] };
  const stampText = date => Number.isNaN(date.getTime()) ? "Unavailable"
    : date.toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const agoText = date => {
    if (Number.isNaN(date.getTime())) return "";
    // Local parts only — a UTC date key rolls PH (UTC+8) back a day.
    const dayKey = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((dayKey(new Date()) - dayKey(date)) / 864e5);
    return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? days + " days ago" : "";
  };
  // The whole id stays in the text (it IS the audit trail); only its tail is dimmed so the
  // readable head of a uuid carries the row.
  const actorText = value => {
    const id = String(value || "Unknown");
    return id.length > 10 ? [h("strong", { key: "head" }, id.slice(0, 8)), h("span", { key: "tail", className: "pc-ah-dim" }, id.slice(8))]
      : h("strong", null, id);
  };
  const shares = [["Direct", "direct"], ["Indirect", "indirect"], ["Target Margin", "margin"]];
  // A first allocation has nothing to compare against, so it reads as three plain chips.
  // Only a real adjustment earns the before -> after table.
  const sharesChips = after => h("div", { className: "pc-ah-chips" }, shares.map(([label, key]) =>
    h("span", { key, className: "pc-ah-chip" }, h("span", { className: "pc-ah-chip-k" }, label), h("strong", null, after[key] + "%"))));
  const changeGrid = (before, after) => h("div", { className: "pc-ah-grid" },
    h("span", { className: "pc-ah-head pc-ah-head-first" }, "Share"),
    h("span", { className: "pc-ah-head" }, "Before"),
    h("span", null),
    h("span", { className: "pc-ah-head" }, "After"),
    shares.map(([label, key]) => {
      const delta = after[key] - before[key];
      return h(React.Fragment, { key },
        h("span", { className: "pc-ah-label" }, label),
        h("span", { className: "pc-ah-was" }, before[key] + "%"),
        h("span", { className: "pc-ah-arrow", "aria-hidden": "true" }, "→"),
        h("span", { className: "pc-ah-now" }, after[key] + "%",
          delta ? h("span", { className: "pc-ah-delta" }, (delta > 0 ? "+" : "−") + Math.abs(delta)) : null));
    }));
  const entry = (row, index) => {
    const stamp = asDate(row.createdAt);
    const relative = agoText(stamp);
    const before = split(row, "old"), after = split(row, "new");
    return h("li", { key: row.id, className: "pc-ah-item" },
      h("div", { className: "pc-ah-top" },
        h("span", { className: "pc-ah-time" }, stampText(stamp)),
        relative && h("span", { className: "pc-ah-rel" }, relative),
        h("span", { className: "pc-ah-tag" + (before ? (index === 0 ? " pc-ah-tag-latest" : "") : " pc-ah-tag-first") },
          before ? (index === 0 ? "In effect now" : "Adjusted") : "First allocation")),
      after ? (before ? changeGrid(before, after) : sharesChips(after)) : null,
      before ? null : h("p", { className: "pc-ah-note" }, "The period had no allocation before this — these percentages set it."),
      h("div", { className: "pc-ah-detail" },
        h("p", { className: "pc-ah-line" }, h("span", { className: "pc-ah-k" }, "Reason"), h("span", null, row.reason || "—")),
        h("p", { className: "pc-ah-line", title: String(row.createdBy || "Unknown") },
          h("span", { className: "pc-ah-k" }, "Changed by"), h("span", { className: "pc-ah-id" }, actorText(row.createdBy)))));
  };
  return h("dialog", { ref: dialog, className: "pc-allocation-history", "aria-labelledby": "pc-allocation-history-title",
    onCancel: event => { event.preventDefault(); onClose(); }, onClose,
    onClick: event => { if (event.target === dialog.current) onClose(); } },
    h("header", { className: "pc-ah-header" },
      h("div", { className: "pc-ah-heading" },
        h("h3", { id: "pc-allocation-history-title" }, "Allocation History"),
        h("p", { className: "pc-ah-sub" }, h("span", null, periodLabel),
          h("span", { className: "pc-ah-count" }, rows.length, rows.length === 1 ? " change" : " changes"))),
      h("button", { type: "button", className: "pc-ah-close", "aria-label": "Close allocation history", title: "Close allocation history", autoFocus: true, onClick: onClose }, "×")),
    rows.length ? h("ul", { className: "pc-allocation-history-list" }, rows.map(entry))
      : h("div", { className: "pc-ah-empty" }, h("strong", null, "No changes yet"),
        h("p", null, "This period still uses the allocation it started with.")),
    h("p", { className: "pc-ah-foot" }, "Allocation history is permanent — entries can never be edited or removed."));
}
function _pcBillingRequestHTML(project, periods, request) {
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const money = value => "₱" + (Number(value) || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  // Client billing periods only: each billing's amount and the total allocated. No spending on this page.
  const rows = periods.filter(p => p.fundingType !== "president").slice().sort((a, b) =>
    (Number(a.year) || 0) - (Number(b.year) || 0) || monthNames.indexOf(a.month) - monthNames.indexOf(b.month)
    || (Number(a.billingNumber) || 0) - (Number(b.billingNumber) || 0) || (Number(a.partialNo) || 0) - (Number(b.partialNo) || 0))
    .map(p => ({ name: _pcBillingName(p), when: _pcBillingWhen(p), budget: Number(p.monthlyBudget) || 0 }));
  if (!rows.length) throw new Error("No client billing periods are available.");
  const allocated = rows.reduce((sum, p) => sum + p.budget, 0);
  const now = new Date();
  const issued = now.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
  const clientName = project.clientName || project.clientEmail || "";
  const clientEmail = project.clientName && project.clientEmail ? project.clientEmail : "";
  // Under the client's name: the company typed in the percentage window, else the email.
  const clientSub = String(request.company == null ? "" : request.company).trim() || clientEmail;
  // The owner's layout (14 Dec 2026, the Project Management sample PDF): nothing under the
  // document name. Still a DAC'S page: DAC'S letterhead and footer.
  const letterhead = typeof window.dacsPrintHeader === "function" ? window.dacsPrintHeader("Billing Request")
    : '<header><strong>DAC\'S BUILDING DESIGN SERVICES</strong></header>';
  // Payment details and the e-signature: shared with Project Management's Billing Request
  // (js/billing-receipts.js), so both pages show the same account. Left out without that module.
  const receipts = window.BillingReceipts || {};
  const shared = typeof receipts.requestPayBoxHTML === "function";
  // From 4 billings on, one line each (Payment details takes room), so up to 7 fit one A4 sheet
  // under the DAC'S logo letterhead (checked 14 Dec 2026); more continue on a second sheet, no row split.
  const manyRows = rows.length > 3;
  // Tighter on paper than on screen, so the whole request fits one A4 sheet.
  // Used by Print / Save PDF and, under body.pdf, by Download PDF.
  const paper = '.parties{margin-top:12px}.lead{margin-top:10px}.req{margin-top:10px;padding:10px 14px}.sec{margin-top:12px}table{margin-top:4px}'
    + '.bk tbody td,.bk tbody th{padding:4px 12px}.bk small{margin-top:0}.bk tfoot th,.bk tfoot td{padding:7px 12px}'
    + (manyRows ? '.bk small{display:inline;margin-left:8px}' : '')
    + '.spacer{min-height:14px}.line{height:40px}.foot{margin-top:12px}'
    + '.sigs,.foot,.bk tr{break-inside:avoid}'
    + (shared ? receipts.requestExtrasPaperCSS(manyRows) : '');
  const css = 'body{margin:0;background:#e9ebe8;font:13px/1.5 Arial,Helvetica,sans-serif;color:#17251d;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
    + '.toolbar{max-width:794px;margin:24px auto 0;display:flex;justify-content:flex-end;gap:8px}'
    + '.toolbar button{font:700 13px Arial;background:#1a5c3a;color:#fff;border:0;border-radius:6px;padding:9px 16px;cursor:pointer}'
    + '.toolbar .ghost{background:#fff;color:#1a5c3a;box-shadow:inset 0 0 0 1px #1a5c3a}.toolbar button:disabled{opacity:.6;cursor:wait}'
    + '.page{max-width:794px;min-height:1123px;margin:16px auto 40px;background:#fff;box-shadow:0 2px 12px rgba(23,37,29,.12);box-sizing:border-box;padding:48px 56px 44px;display:flex;flex-direction:column}'
    + '.eb{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6b7280}.g{color:#1a5c3a}'
    + '.titlebar{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;margin-top:6px}'
    + 'h1{margin:0;font-size:28px;font-weight:700;letter-spacing:-.01em}'
    + '.meta{display:grid;grid-template-columns:auto auto;column-gap:16px;row-gap:3px;font-size:12px;text-align:right}.meta span:nth-child(odd){color:#6b7280}.meta span:nth-child(even){font-weight:700}'
    + '.parties{display:flex;margin-top:24px;border:1px solid #dfe5e1;border-radius:6px}.parties>div{flex:1 1 0;min-width:0;padding:14px 18px}.parties>div:not(:last-child){border-right:1px solid #dfe5e1}'
    + '.n{font-size:15px;font-weight:700;margin-top:6px}.d{color:#4b5563}'
    + '.lead{margin:22px 0 0;color:#374151}'
    + '.req{margin-top:18px;background:#f2f6f3;border:1px solid #cfd9d2;border-radius:6px;padding:16px 18px;display:flex;justify-content:space-between;align-items:center;gap:16px}'
    + '.req .basis{font-size:20px;font-weight:700;margin-top:4px}.req .amt{font-size:26px;font-weight:700;color:#1a5c3a;font-variant-numeric:tabular-nums;white-space:nowrap}'
    + '.sec{margin-top:26px}'
    + 'table{width:100%;border-collapse:collapse;margin-top:8px;font-variant-numeric:tabular-nums}'
    + 'thead th{background:#f2f6f3;text-align:left;padding:9px 12px;font-size:11px;font-weight:700;color:#4b5563;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #cfd9d2}'
    + '.bk tbody td,.bk tbody th{padding:11px 12px;border-bottom:1px solid #e8ece9;text-align:left;vertical-align:top}.bk tbody th{font-weight:600}'
    + '.bk small{display:block;font-weight:400;color:#6b7280;font-size:12px;margin-top:2px}'
    // Billing No. (owner, 14 Dec 2026): the column is as wide as its heading, never wrapped.
    + '.bk td:last-child,.bk thead th:last-child{text-align:right}.bk .no{width:1%;white-space:nowrap}.bk td.no{color:#9ca3af}'
    + '.bk tfoot th,.bk tfoot td{padding:13px 12px;border-top:2px solid #1a5c3a}.bk tfoot th{text-align:right;font-size:12px;text-transform:uppercase;letter-spacing:.05em}.bk tfoot td{text-align:right;font-size:16px;font-weight:700;color:#1a5c3a}'
    + '.spacer{flex:1;min-height:40px}'
    // .line is positioned so the printed name sits on top of the e-signature's lower edge.
    + '.sigs{display:grid;grid-template-columns:minmax(0,320px);justify-content:center;text-align:center}.line{position:relative;border-bottom:1px solid #17251d;height:48px;box-sizing:border-box;padding-bottom:3px;display:flex;align-items:flex-end;justify-content:center;font-weight:700}.cap{display:flex;justify-content:space-between;font-size:11px;color:#6b7280;margin-top:6px}'
    + '.foot{margin-top:28px;padding-top:10px;border-top:1px solid #e8ece9;display:flex;justify-content:space-between;font-size:10px;color:#9ca3af}'
    + (shared ? receipts.requestExtrasCSS : '')
    // On paper the page fills the sheet (A4 less the 10mm margins, 2mm spare so it
    // never spills onto a blank second page), so the spacer pushes Prepared by and
    // the footer to the bottom of the paper.
    + '@media print{body{background:#fff}.toolbar{display:none}.page{margin:0 auto;box-shadow:none;min-height:275mm;padding:0}'
    + paper + '@page{size:A4 portrait;margin:10mm}}'
    // Download PDF captures one A4 sheet (794px wide, a hair under one page tall)
    // with the same 10mm margins and the same tight rules, so the file matches the printed page.
    + 'body.pdf .page{width:794px;max-width:none;min-height:1118px;margin:0;padding:38px;box-shadow:none}'
    + paper.replace(/(^|\})([^{}]+)\{/g, (m, end, sel) => end + sel.split(",").map(s => "body.pdf " + s.trim()).join(",") + "{");
  // Download PDF (11 Dec 2026): the Acknowledgement Receipt's download, from js/billing-receipts.js.
  const download = window.BillingReceipts && typeof window.BillingReceipts.downloadPdfScript === "function"
    ? window.BillingReceipts.downloadPdfScript(["Billing Request", project.name || project.code].filter(Boolean).join(" - ")) : "";
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Billing Request</title><style>' + css + '</style></head><body>'
    + '<div class="toolbar">' + (download ? '<button type="button" id="dlPdf">Download PDF</button>' : '')
    + '<button type="button"' + (download ? ' class="ghost"' : '') + ' onclick="window.print()">Print / Save PDF</button></div>'
    + '<div class="page">' + letterhead
    + '<div class="titlebar"><div><h1>Billing Request</h1></div>'
    + '<div class="meta">' + (project.code ? '<span>Reference</span><span>' + esc(project.code) + '</span>' : '') + '<span>Date issued</span><span>' + esc(issued) + '</span></div></div>'
    + '<div class="parties">' + (clientName ? '<div><div class="eb">Requested to</div><div class="n">' + esc(clientName) + '</div>' + (clientSub ? '<div class="d">' + esc(clientSub) + '</div>' : '') + '</div>' : '')
    + '<div><div class="eb">Project</div><div class="n">' + esc(project.name) + '</div>' + (project.location ? '<div class="d">' + esc(project.location) + '</div>' : '') + '</div></div>'
    + '<p class="lead">Please release the next billing funds to support continued project work. The breakdown below lists each client billing period.</p>'
    + '<div class="req"><div><div class="eb g">Requested this billing</div><div class="basis">' + esc(request.percent) + '% of Project Budget</div></div><div class="amt">' + money(request.amount) + '</div></div>'
    + '<div class="sec eb g">Billing breakdown</div>'
    + '<table class="bk"><thead><tr><th scope="col" class="no">Billing No.</th><th scope="col">Billing</th><th scope="col">Amount</th></tr></thead><tbody>'
    + rows.map((p, i) => '<tr><td class="no">' + String(i + 1).padStart(2, "0") + '</td><th scope="row">' + esc(p.name) + '<small>' + esc(p.when) + '</small></th><td>' + money(p.budget) + '</td></tr>').join('')
    + '</tbody><tfoot><tr><th scope="row" colspan="2">Total Allocated</th><td>' + money(allocated) + '</td></tr></tfoot></table>'
    + (shared ? receipts.requestPayBoxHTML() : '')
    + '<div class="spacer"></div>'
    + '<div class="sigs"><div><div class="eb">Prepared by</div>' + (shared ? receipts.requestSignHTML() : '') + '<div class="line">' + esc(request.preparedBy || '') + '</div><div class="cap"><span>Signature over printed name</span><span>Date</span></div></div></div>'
    + '<div class="foot"><span>DAC\'S Building Design Services · Billing Request</span><span>Generated ' + esc(now.toLocaleString("en-PH")) + '</span></div>'
    + '</div>' + download + '</body></html>';
}
async function _pcPrintBillingRequest(project, percent, preparedBy, company) {
  if (window.currentUserRole !== "owner") return;
  if (!(percent > 0)) return;
  const popup = window.open("", "_blank");
  if (!popup) { window.alert("Please allow pop-ups to open the billing request."); return; }
  popup.document.write("<p>Preparing billing request…</p>");
  popup.document.close();
  try {
    const folder = await db.collection("folders").doc(project.id).get();
    if (!folder.exists) throw new Error("Project is no longer available.");
    const fresh = { ...folder.data(), id: folder.id, code: shortRef("FLD", folder.id), location: folder.data().description || "" };
    if (!fresh.userId) throw new Error("Project owner is unavailable.");
    const contractDoc = await db.collection("folderBudgets").doc(project.id).get();
    const contract = contractDoc.exists ? Number(contractDoc.data().totalBudget) || 0 : 0;
    if (!(contract > 0)) throw new Error("Project has no contract amount.");
    const snapshots = await Promise.all(["projects", "projectBudgets"].map(name => db.collection(name).where("userId", "==", fresh.userId).get()));
    const [allPeriods, budgets] = snapshots.map(s => s.docs.map(d => ({ ...d.data(), id: d.id })));
    const budgetMap = new Map(budgets.map(b => [b.id, Number(b.monthlyBudget) || 0]));
    const periods = allPeriods.filter(p => p.folderId === project.id && p.fundingType !== "president")
      .map(p => ({ ...p, monthlyBudget: budgetMap.get(p.id) || 0 }));
    if (fresh.clientEmail) {
      const clients = await db.collection("clientUsers").where("email", "==", fresh.clientEmail).get();
      // Only use an unambiguous profile matching this folder's assigned client.
      if (clients.docs.length === 1) {
        const client = clients.docs[0].data();
        fresh.clientName = ((client.firstName || "") + " " + (client.lastName || "")).trim();
      }
    }
    if (window.currentUserRole !== "owner") throw new Error("Owner access is required.");
    if (popup.closed) return;
    popup.document.open();
    popup.document.write(_pcBillingRequestHTML(fresh, periods, { percent, amount: window.BillingReceipts.requestAmount(contract, percent), preparedBy, company }));
    popup.document.close();
  } catch (error) {
    popup.close();
    window.alert("Could not prepare the billing request. Please refresh and try again.");
    console.error("Billing request", error);
  }
}
// The Overall Billing Acknowledgement button (Proof of Payments): reads the contract amount first,
// so the page can print each billing's share of it (owner, 20 Dec 2026). No contract: no percentages.
// Also how each billing was paid (0142 / 0143), read fresh so an edit made a moment ago is on the page.
async function _pcOpenOverall(project) {
  if (window.currentUserRole !== "owner" || !window.BillingReceipts) return;
  let contract = 0;
  const payments = {};
  try {
    const [doc, folder] = await Promise.all(["folderBudgets", "folders"].map(name => db.collection(name).doc(project.id).get()));
    contract = doc.exists ? Number(doc.data().totalBudget) || 0 : 0;
    const uid = folder.exists ? folder.data().userId : "";
    if (!uid) throw new Error("Project is no longer available.");
    const budgets = await db.collection("projectBudgets").where("userId", "==", uid).get();
    budgets.docs.forEach(d => { const pay = window.bpPaymentOf(d.data()); if (pay) payments[d.id] = pay; });
  } catch (error) {
    window.alert("Could not read the contract amount and the payments. Please refresh and try again.");
    console.error("Overall billing acknowledgement", error);
    return;
  }
  if (window.currentUserRole !== "owner") return;
  window.BillingReceipts.openOverall(project, contract, payments);
}
// The Acknowledgement Receipt button: reads how this billing was paid (0142 / 0143) first, so the
// window can show it and start with its reference. The server copies it onto the receipt itself (0146).
async function _pcOpenReceipt(project, periodId) {
  if (window.currentUserRole !== "owner" || !window.BillingReceipts) return;
  let pay = null;
  try {
    const budget = await db.collection("projectBudgets").doc(periodId).get();
    if (budget.exists) pay = window.bpPaymentOf(budget.data());
  } catch (error) {
    window.alert("Could not read how this billing was paid. Please refresh and try again.");
    console.error("Acknowledgement receipt", error);
    return;
  }
  if (window.currentUserRole !== "owner") return;
  window.BillingReceipts.openReceipt(project, periodId, pay);
}
// The Billing Request button: set the percentage of the contract first, then open the page.
async function _pcStartBillingRequest(project, totalAllocated) {
  if (window.currentUserRole !== "owner") return;
  let contract = 0;
  try {
    const doc = await db.collection("folderBudgets").doc(project.id).get();
    contract = doc.exists ? Number(doc.data().totalBudget) || 0 : 0;
  } catch (error) {
    window.alert("Could not prepare the billing request. Please refresh and try again.");
    console.error("Billing request", error);
    return;
  }
  if (window.currentUserRole !== "owner") return;
  if (!(contract > 0)) {
    window.alert("This project has no contract amount yet, so a percentage cannot be worked out.");
    return;
  }
  window.BillingReceipts.askRequestPercent({ projectName: project.name, contract, allocated: totalAllocated,
    // What is left of the contract and each figure's share of it (owner, 14 Dec 2026),
    // under Project Control's name for contract − Fund Allocated — never "Remaining".
    showRemaining: true, remainingLabel: PF_LABELS.contractLessAllocated, shareLabel: "the contract",
    // The client's company (owner, 14 Dec 2026), remembered in this browser for this project, never saved.
    companyKey: "dacs.billingRequest.company.pc." + project.id,
    onContinue: (percent, preparedBy, company) => _pcPrintBillingRequest(project, percent, preparedBy, company) });
}
function BillingPeriodsDrill({ project, childMonths, payrollRaw, expensesRaw, overheadRaw, allocationMap, allocationAdjustments, onBack, period, finance }) {
  const h = React.createElement;
  const owner = window.currentUserRole === "owner";
  // A billing's fund balance and the project's total are CUMULATIVE: under a
  // date filter the costs shrink but the funds do not, so they read All Time only.
  const allTime = period == null || period === "All Time";
  // Two billings can carry the same number (Sample Residence #3): flagged for the
  // office to renumber, never renumbered here. Cards stay matched by period id.
  const duplicates = pfDuplicateBillingNumbers(childMonths);
  const [historyId, setHistoryId] = React.useState(null);
  // Redesign 14 Dec 2026: which billings show (all / client / Cover) and the
  // colour guide. Screen state only — nothing here is saved or computed.
  const [kindFilter, setKindFilter] = React.useState("all");
  const [guideOpen, setGuideOpen] = React.useState(false);
  const openCreate = _pcMoneyAction(() => window.openCreateMonthModal && window.openCreateMonthModal(project.id));
  const openEdit = _pcMoneyAction(id => window.openEditProjectModal && window.openEditProjectModal(id));
  const openDelete = id => window.confirmDeleteProject && window.confirmDeleteProject(id);
  // Newest billing first, by the year and month it was raised, then its number.
  // (Sorting the labels as text put April after February.)
  const monthIndex = m => ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf((m || {}).month);
  const cards = childMonths.map(m => {
    const actual = _pcActualsForPeriod(m, payrollRaw, expensesRaw, overheadRaw);
    const cover = m.fundingType === "president";
    const budget = cover ? 0 : Number(m.monthlyBudget) || 0;
    // Materials split out of directActual so Labor reads as DIRECT labor only;
    // indirect payroll + period-attributed overhead stay in Overhead, per the money model.
    const mat = expensesRaw.filter(e => e.projectId === m.id).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const lab = actual.directActual - mat;
    const ovh = actual.indirectActual;
    const totalCost = actual.directActual + actual.indirectActual;
    const noBudget = budget <= 0;
    const remain = budget - totalCost;
    // The card's own stats read against the WHOLE period budget (Period Budget /
    // Remaining right above), so the badge measures the same thing — but the
    // bands and the percentage come from the shared engine, never from here.
    const st = pcAllocationStatus(totalCost, budget);
    const band = PC_PERIOD_BANDS[st.key] || PC_PERIOD_BANDS.empty;
    const spentPct = st.pct == null ? 0 : st.pct;
    return { id: m.id, label: _pcBillingWhen(m) || _pcBillingName(m), fundingLabel: _pcBillingName(m),
      cover, budget, mat, lab, ovh, totalCost, remain, noBudget, spentPct,
      healthCls: band.cls, healthLabel: band.label, barClr: band.color,
      tileTop: monthIndex(m) >= 0 ? String(m.month).slice(0, 3).toUpperCase() : null, tileBottom: m.year ? String(m.year) : "",
      sortKey: (Number(m.year) || 0) * 100 + monthIndex(m) + 1, billingNumber: Number(m.billingNumber) || 0, partialNo: Number(m.partialNo) || 0,
      payment: owner && !cover ? m.payment || null : null,
      view: owner && !cover ? pcPeriodAllocationView(budget, (allocationMap || {})[m.id], actual.directActual, actual.indirectActual) : null,
      expCount: expensesRaw.filter(e => e.projectId === m.id).length,
      payCount: payrollRaw.filter(p => p.projectId === m.id).length };
  }).sort((a, b) => b.sortKey - a.sortKey || b.billingNumber - a.billingNumber || b.partialNo - a.partialNo || b.label.localeCompare(a.label));
  const totalAllocated = cards.reduce((sum, c) => sum + c.budget, 0);
  // A purchase on a project with NO billing period (0096) belongs to no card,
  // but it is spent: it counts in Total Spent and is named below the cards.
  const noPeriodSpent = expensesRaw.filter(e => !e.projectId && e.folderId === project.id).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  // "office review" only while one of those lines still waits — "Cover is right" (Stage 4, Q6) clears it. Words only.
  const noPeriodReview = typeof window.expPurNeedsReview === "function"
    && expensesRaw.some(e => !e.projectId && e.folderId === project.id && window.expPurNeedsReview(e.purchaseLineId));
  const periodIds = new Set(childMonths.map(m => m.id));
  const unassignedOverhead = overheadRaw.filter(e => !e.deletedAt && e.scope !== "company" && e.folderId === project.id && !periodIds.has(e.billingPeriodId))
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const totalSpent = cards.reduce((sum, c) => sum + c.totalCost, 0) + noPeriodSpent + unassignedOverhead;
  const historyPeriod = owner && cards.find(c => c.id === historyId && !c.cover);
  // ONE Total Allocation Remaining for the project — the same figure as the
  // hero (finance view: this project AND its Additional Works). The cards list
  // only this project's billings, so whatever the Additional Works add is named
  // on its own line and the header still adds up.
  const ownRemainingCents = pfCents(totalAllocated) - pfCents(totalSpent);
  const projectRemainingCents = finance && finance.remaining && finance.remaining.totalCents != null
    ? finance.remaining.totalCents : ownRemainingCents;
  const awAdjustCents = projectRemainingCents - ownRemainingCents;
  // ── Layout: compact redesign, 14 Dec 2026 (owner-approved canvas "Billing
  // Periods redesign"; styles in css/billing-periods.css) ─────────────────────
  // Words and layout only: every figure is the one computed above, formatted the
  // way it always was (the header's Financial MVP figures carry centavos; the
  // in-card figures keep the screen's whole-peso style). The tests read
  // .drill-stat (label first, value second) and .pc-period-card, so both stay.
  // Cover money is a SUBSET of Total Spent: it is named, never added on top.
  const clientCount = cards.filter(c => !c.cover).length;
  const coverCount = cards.length - clientCount;
  const filter = kindFilter || "all";
  const shown = cards.filter(c => filter === "all" || (filter === "cover") === c.cover);
  // How much of the client billings is used — All Time only (the costs follow a
  // date filter, the funds do not), and not while Additional Works shift the total.
  const usedPct = allTime && awAdjustCents === 0 && totalAllocated > 0 ? totalSpent / totalAllocated * 100 : null;
  const svg = paths => h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
    paths.map((d, i) => h("path", { key: i, d })));
  const icInfo = svg(["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M12 16v-4", "M12 8h.01"]);
  const icHelp = svg(["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4", "M12 17h.01"]);
  const icPrint = svg(["M6 9V2h12v7", "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2", "M6 14h12v8H6z"]);
  const icHistory = svg(["M3 3v5h5", "M3.05 13A9 9 0 1 0 6 5.3L3 8", "M12 7v5l4 2"]);
  const icWarn = svg(["M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", "M12 9v4", "M12 17h.01"]);
  // A note above the cards: "info" explains a figure, "warn" asks for a check.
  const note = (tone, key, content, extra) => h("div", { key, className: "pc-bp-note" + (extra ? " " + extra : ""), "data-tone": tone, role: "note" },
    tone === "warn" ? icWarn : icInfo, h("span", null, ...[].concat(content)));
  // A summary box. Its value is a ready string.
  const tile = (label, value, tone, note, extra) => h("div", { className: "drill-stat", key: label, "data-tone": tone },
    h("div", { className: "lbl" }, label),
    h("div", { className: "val" }, value),
    extra || null,
    note ? h("div", { className: "pc-bp-tile-note" }, note) : null);
  const chip = (label, value) => h("div", { className: "pc-bp-chip", key: label },
    h("span", { className: "lbl" }, label), h("span", { className: "val" }, "₱ ", peso(value)));
  const swatch = kind => h("span", { className: "pc-bp-swatch pc-bp-swatch-" + kind, "aria-hidden": "true" });
  const tab = (key, label, count) => h("button", { type: "button", key, className: "pc-bp-tab" + (filter === key ? " is-on" : ""),
    "aria-pressed": filter === key ? "true" : "false", onClick: () => setKindFilter(key) },
    key === "all" ? null : swatch(key), label, h("span", { className: "pc-bp-count" }, String(count)));
  // The card's headline figure: the billing's Fund balance, or for a Cover
  // billing the money the company paid.
  const lead = c => {
    if (c.cover) return h("div", { className: "pc-bp-lead" },
      h("div", { className: "pc-bp-lbl" }, "Cover Expenses"),
      h("div", { className: "pc-bp-big pc-bp-big-cover" }, "₱ ", peso(c.totalCost)),
      h("div", { className: "pc-bp-lead-note" }, "Paid by the company · counted in Total Spent"));
    if (c.noBudget) return h("div", { className: "pc-bp-lead" },
      h("div", { className: "pc-bp-lbl" }, "Period Budget"),
      h("div", { className: "pc-bp-big pc-bp-big-muted" }, "Not set"),
      h("div", { className: "pc-bp-lead-note" }, c.totalCost > 0 ? "No budget · these costs still count in Total Spent" : "Nothing spent yet"));
    return h("div", { className: "pc-bp-lead" },
      h("div", { className: "pc-bp-lead-row" },
        h("div", { className: "pc-bp-lead-main" },
          h("div", { className: "pc-bp-lbl" }, PF_LABELS.fundBalance),
          h("div", { className: "pc-bp-big" + (allTime && c.remain < 0 ? " pc-bp-big-neg" : "") },
            allTime ? pfPeso(pfCents(c.budget) - pfCents(c.totalCost)) : PF_LABELS.allTimeOnly,
            h("span", { className: "pc-bp-of" }, "of " + pfPeso(pfCents(c.budget))))),
        h("div", { className: "pc-bp-pct" }, c.spentPct.toFixed(1) + "% used")),
      h("div", { className: "pc-fld-card-progress" },
        h("div", { className: "pc-fld-card-progress-fill", style: { width: Math.min(c.spentPct, 100) + "%", background: c.barClr } })));
  };
  const allocation = c => c.view ? h(AllocationBands, { view: c.view })
    : h("div", { className: "pc-allocation-legacy" },
      h("p", { className: "pc-bp-alloc-text" }, icInfo, h("span", null, h("strong", null, "Allocation not configured."),
        " Apply Policy to split this billing's fund — by default 70% Direct, 20% Indirect and 10% Target Margin Reserve.")),
      h("button", { type: "button", className: "pc-btn-ghost", onClick: () => { if (window.currentUserRole === "owner") openEdit(c.id); } }, Ico.plus, " Apply Policy"));
  // 0142: how the client paid this billing — words and a link, never an amount.
  const paid = c => {
    const pay = c.payment;
    if (!pay) return null;
    const method = pay.method && window.bpPayMethodLabel ? window.bpPayMethodLabel(pay.method, pay.bank) : "";
    const words = [method && "Paid via " + method, pay.reference && "Ref. " + pay.reference].filter(Boolean).join(" · ");
    return h("div", { className: "pc-bp-paid" }, h("span", null, words || "Payment receipt"),
      pay.receiptPath && window.DacsReceipts && h("a", { href: window.DacsReceipts.publicUrl(pay.receiptPath), target: "_blank", rel: "noopener", "aria-label": "View receipt of " + c.label }, "View receipt"));
  };
  const card = c => h("article", { key: c.id, className: "pc-period-card", "data-kind": c.cover ? "cover" : "client" },
    h("div", { className: "pc-period-head" },
      h("div", { className: "pc-bp-tile", "aria-hidden": "true" },
        c.tileTop ? [h("span", { key: "m" }, c.tileTop), h("small", { key: "y" }, c.tileBottom)] : Ico.calendar),
      h("div", { className: "pc-period-title" }, h("h3", { className: "pc-period-name" }, c.label),
        h("div", { className: "pc-period-funding" }, c.cover ? "Company-paid (Cover)" : c.fundingLabel)),
      owner && !c.cover && h("span", { className: "pc-bp-pill " + c.healthCls }, h("span", { className: "pc-bp-dot", style: { background: c.barClr } }), c.healthLabel),
      h("div", { className: "pc-period-actions" },
        !_staff() && h("button", { className: "pc-row-icon", title: "Edit period", "aria-label": "Edit " + c.label, onClick: () => openEdit(c.id) }, Ico.pencil),
        h("button", { className: "pc-row-icon pc-row-icon-danger", title: "Delete period", "aria-label": "Delete " + c.label, onClick: () => openDelete(c.id) }, Ico.trash))),
    owner && h("div", { className: "pc-bp-body" },
      lead(c),
      paid(c),
      h("div", { className: "pc-bp-chips" },
        !c.cover && chip("Spent", c.totalCost),
        chip("Materials", c.mat),
        chip("Labor", c.lab),
        c.ovh > 0 && chip("Overhead", c.ovh)),
      !c.cover && allocation(c)),
    h("div", { className: "pc-bp-foot" },
      h("span", { className: "pc-period-meta" }, c.expCount + " expense" + (c.expCount !== 1 ? "s" : "") + " · " + c.payCount + " payroll entr" + (c.payCount !== 1 ? "ies" : "y")),
      owner && !c.cover && h("div", { className: "pc-bp-actions" },
        h("button", { type: "button", className: "pc-btn-ghost", onClick: () => _pcOpenReceipt(project, c.id) }, Ico.doc, "Acknowledgement Receipt"),
        h("button", { type: "button", className: "pc-btn-ghost pc-allocation-history-button", onClick: () => { if (window.currentUserRole === "owner") setHistoryId(c.id); } }, icHistory, "Allocation History"))));
  return h("section", { className: "drill pc-bp" },
    h("button", { className: "back-btn", onClick: onBack }, Ico.arrowL, " Back to Project Control"),
    h("div", { className: "drill-head" },
      h("div", { className: "pc-bp-titles" },
        h("div", { className: "pc-bp-eyebrow" }, project.name, project.code ? " · " + project.code : ""),
        h("h2", null, "Billing Periods")),
      h("div", { className: "pc-bp-head-actions" },
        owner && clientCount > 0 && h("button", { type: "button", className: "pc-btn-ghost", onClick: () => _pcOpenOverall(project) }, Ico.doc, "Overall Billing Acknowledgement"),
        owner && clientCount > 0 && h("button", { type: "button", className: "pc-btn-ghost", onClick: () => _pcStartBillingRequest(project, totalAllocated) }, icPrint, "Billing Request"),
        !_staff() && h("button", { className: "btn-primary", onClick: openCreate }, Ico.plus, " New Billing Period"))),
    owner && h("div", { className: "pc-bp-stats" },
      allTime
        ? tile(PF_LABELS.totalRemaining, pfPeso(projectRemainingCents), projectRemainingCents >= 0 ? "accent" : "warn",
          (projectRemainingCents >= 0 ? "Money left from client billings" : "More spent than the client billings")
            + (usedPct == null ? "" : " · " + usedPct.toFixed(1) + "% used"),
          usedPct == null ? null : h("div", { className: "pc-bp-bar" }, h("div", { style: { width: Math.min(Math.max(usedPct, 0), 100) + "%" } })))
        : tile(PF_LABELS.totalRemaining, PF_LABELS.allTimeOnly, "plain", "A running total — pick All Time to see it"),
      tile("Total Allocated", pfPeso(pfCents(totalAllocated)), "plain", clientCount + " client billing" + (clientCount === 1 ? "" : "s")),
      tile("Total Spent", pfPeso(pfCents(totalSpent)), "plain", coverCount > 0 ? "Includes company-paid (Cover) costs" : "Materials, labor and overhead"),
      tile("Billing periods", String(cards.length), "plain", clientCount + " client · " + coverCount + " company-paid")),
    h("p", { className: "pc-bp-range" },
      h("span", { className: "pc-bp-range-chip" }, Ico.calendar, "Date range: " + (allTime ? "All Time" : period)),
      owner ? "Costs follow the date range picked in Project Control. Billing Requests always use every client billing."
        : "The counts follow the date range picked in Project Control."),
    // Spending that sits in no card is named here with its amount, so the
    // cards' Fund balances and the Total Allocation Remaining above can be
    // squared by eye. Display only: both amounts are already in Total Spent.
    (() => {
      const notes = [
        owner && unassignedOverhead > 0 && note("info", "ovh",
          ["₱ ", peso(unassignedOverhead), " of project overhead has no billing period. It counts in Total Spent, but not in any card below or in the Billing Request."]),
        owner && allTime && awAdjustCents !== 0 && note("info", "aw",
          ["Total Allocation Remaining includes this project's Additional Works, whose billings and costs are not listed here: ", pfPeso(awAdjustCents), "."]),
        noPeriodSpent > 0 && note(noPeriodReview ? "warn" : "info", "cover", owner
          ? ["₱ ", peso(noPeriodSpent), " of Cover material has no billing period yet — it counts in Total Spent", noPeriodReview ? "; office review needed." : "."]
          : "Some Cover material has no billing period yet" + (noPeriodReview ? " — office review needed." : ".")),
        ...duplicates.map((g) => note("warn", "dup-" + g.number, pfDuplicateText(g), "pc-period-duplicate"))
      ].filter(Boolean);
      return notes.length > 0 && h("div", { className: "pc-bp-notes" }, notes);
    })(),
    cards.length > 0 && h("div", { className: "pc-bp-toolbar" },
      clientCount > 0 && coverCount > 0
        ? h("div", { className: "pc-bp-tabs", role: "group", "aria-label": "Show billing periods" },
          tab("all", "All", cards.length), tab("client", "Client billings", clientCount), tab("cover", "Company-paid (Cover)", coverCount))
        : h("span", { className: "pc-bp-order" }, "Newest first"),
      h("button", { type: "button", className: "pc-bp-guide-btn", "aria-expanded": guideOpen ? "true" : "false", onClick: () => setGuideOpen(o => !o) },
        icHelp, guideOpen ? "Hide color guide" : "What do the colors mean?")),
    guideOpen && h("div", { className: "pc-bp-guide", role: "note" },
      h("p", null, swatch("client"), h("span", null, h("strong", null, "Client billing"), " — money the client paid for this billing. It is the budget its costs are spent from.")),
      h("p", null, swatch("cover"), h("span", null, h("strong", null, "Company-paid (Cover)"), " — the company paid because the client's money ran out. These costs still count in Total Spent.")),
      owner && h("p", null, swatch("fund"), h("span", null, h("strong", null, PF_LABELS.fundBalance), " — the billing's budget minus everything spent from it: materials, labor and overhead."))),
    !cards.length ? h("div", { className: "pc-feed-empty" }, "No billing periods yet.")
      : h("div", { className: "pc-period-grid" }, shown.map(card)),
    historyPeriod && h(AllocationHistory, { key: historyPeriod.id, periodId: historyPeriod.id, periodLabel: historyPeriod.label, adjustments: allocationAdjustments, onClose: () => setHistoryId(null) }));
}
// The newest 10 labor and material entries. OtherPages opens it under its own box.
function RecentEntries({ onOpen, laborTx, materialTx }) {
  const h = React.createElement;
  const [tab, setTab] = React.useState("all");
  // A material split across billing periods is one entry (expense-split-rows.js).
  const materialRows = typeof window.expGroupSplitRows === "function" ? window.expGroupSplitRows(materialTx, "name") : materialTx;
  const items = [
    ...laborTx.map((t) => ({ ...t, kind: "labor" })),
    ...materialRows.map((t) => ({ ...t, kind: "material" }))
  ].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const shown = (tab === "all" ? items : items.filter((i) => i.kind === tab)).slice(0, 10);
  const tabs = [["all", "All", items.length], ["labor", "Labor", laborTx.length], ["material", "Materials", materialRows.length]];
  return h("div", { className: "cbg-recent", role: "group", "aria-label": "Recent entries" },
    h("div", { className: "cbg-seg" }, tabs.map(([k, label, n]) =>
      h("button", { key: k, type: "button", className: tab === k ? "on" : "", "aria-pressed": tab === k, onClick: () => setTab(k) }, label + " · " + n))),
    shown.length ? h("ul", null, shown.map((t, i) => {
      const sub = t.kind === "labor" ? t.role : t.supplier;
      return h("li", { key: t.kind + "-" + (t.id || i) }, h("button", { type: "button", onClick: () => onOpen(t.kind) },
        h("span", { className: "date" }, fmtDate(t.date)),
        h("span", { className: "cbg-kind cbg-" + t.kind }, t.kind === "labor" ? "Labor" : "Materials"),
        h("span", { className: "what" }, h("strong", null, t.name || "—"), sub ? h("small", null, sub) : null),
        _staff() ? null : h("span", { className: "amt" }, "₱ ", peso(t.amount))));
    })) : h("p", { className: "cbg-empty" }, "No entries in these dates."));
}
function pickLatestMonth(childMonths) {
  const sorted = childMonths.slice().sort((a, b) => {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    if ((b.year || 0) !== (a.year || 0)) return (b.year || 0) - (a.year || 0);
    return months.indexOf(b.month || "") - months.indexOf(a.month || "");
  });
  return sorted[0] || null;
}
async function ensureAdditionalWorksPeriod(folderId) {
  const uid = window.currentDataUserId || (firebase.auth().currentUser && firebase.auth().currentUser.uid) || null;
  const now = new Date();
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const month = months[now.getMonth()];
  const year = now.getFullYear();
  let ref = null;
  let createdBudget = false;
  try {
    ref = await db.collection("projects").add({
      userId: uid, month, year, fundingType: "downpayment", folderId,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    if (window.currentUserRole === "owner") {
      await db.collection("projectBudgets").doc(ref.id).set({ userId: uid, monthlyBudget: 0 });
      createdBudget = true;
      const policy = typeof window.pcFolderPolicy === "function"
        ? window.pcFolderPolicy(folderId)
        : window.PC_ALLOCATION_DEFAULTS;
      const result = await window.sbClient.from("project_control_billing_allocations").insert({
        project_id: ref.id, owner_id: uid,
        direct_pct: Number(policy.directPct),
        indirect_pct: Number(policy.indirectPct),
        target_margin_pct: Number(policy.targetMarginPct)
      });
      if (result.error) throw result.error;
    }
    return { id: ref.id, folderId, month, year, monthlyBudget: 0 };
  } catch (err) {
    if (ref) {
      if (createdBudget) await db.collection("projectBudgets").doc(ref.id).delete().catch(() => {});
      await db.collection("projects").doc(ref.id).delete().catch(() => {});
    }
    throw err;
  }
}
// One hidden period per Additional Works job: a second click while the first
// is still saving (three writes, ~1 s) reused to create a duplicate period.
// The job's period list only updates later, so later clicks reuse it too.
// A failed attempt is forgotten, so the next click can try again.
const _awPeriodPending = new Map();
function ensureAdditionalWorksPeriodOnce(folderId) {
  let pending = _awPeriodPending.get(folderId);
  if (!pending) {
    pending = ensureAdditionalWorksPeriod(folderId).catch((err) => {
      _awPeriodPending.delete(folderId);
      throw err;
    });
    _awPeriodPending.set(folderId, pending);
  }
  return pending;
}
async function openAddEntry(kind, childMonths, folder, who = null) {
  // Staff record materials and payroll too (owner decision 2026-10-15); the
  // forms hide budgets from them and Project Control's totals stay hidden.
  let latest = pickLatestMonth(childMonths);
  if (!latest && folder && folder.parentFolderId) {
    try {
      latest = await ensureAdditionalWorksPeriodOnce(folder.id);
    } catch (err) {
      alert("Could not prepare this Additional Works folder: " + (err.message || err));
      return;
    }
  }
  if (!latest) {
    // Staff cannot open Billing Periods or Budget Overview — send them to the owner.
    alert(_staff()
      ? "This project has no billing period yet. Ask the owner to add one, then record entries here."
      : "Add a billing period to this project first (Billing Periods → Manage Periods), then return to record entries.");
    return;
  }
  window.expCurrentProject = { id: latest.id, folderId: latest.folderId, month: latest.month, year: latest.year, monthlyBudget: latest.monthlyBudget };
  const modalId = kind === "labor" ? "addPayrollModal" : "addExpenseModal";
  // Pay on a worker's row: the form opens for that worker (js/add-payroll-ui.js).
  if (kind === "labor" && window.AddPayrollUI && window.AddPayrollUI.startWith) window.AddPayrollUI.startWith(who);
  if (typeof window.openExpModal === "function") window.openExpModal(modalId);
}
function ContractRollup({ contracts, folderPayroll, onOpen }) {
  const rc = React.createElement;
  if (_staff() || !contracts || !contracts.length) return null;
  let agreed = 0, paid = 0;
  contracts.forEach((c) => {
    agreed += Number(c.agreedAmount) || 0;
    paid += (folderPayroll || []).filter((x) => x.contractId === c.id).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  });
  const remaining = agreed - paid;
  return rc("button", { className: "pc-contract-rollup", onClick: () => onOpen && onOpen("labor"), title: "Open the Worker Tracker" },
    rc("div", { className: "pc-cr-label" }, "Contracted Labor ", rc("span", { className: "pc-cr-sub" }, "(" + contracts.length + " contract" + (contracts.length === 1 ? "" : "s") + ") →")),
    rc("div", { className: "pc-cr-figs" },
      rc("div", null, rc("span", null, "Agreed"), rc("strong", null, "₱ ", peso(agreed))),
      rc("div", null, rc("span", null, "Paid"), rc("strong", null, "₱ ", peso(paid))),
      rc("div", null, rc("span", null, "Outstanding"), rc("strong", { className: remaining < 0 ? "lc-neg" : "" }, "₱ ", peso(remaining)))
    )
  );
}
function awLineTotal(item) {
  return (Number(item.materialCost) || 0) + (Number(item.laborCost) || 0);
}
function awCategoryTotal(cat) {
  return (cat.items || []).reduce((s, it) => s + awLineTotal(it), 0);
}
function awSubtotal(categories) {
  return (categories || []).reduce((s, c) => s + awCategoryTotal(c), 0);
}
function awDiscountedTotal(entry) {
  return Math.max(0, awSubtotal(entry.categories) - (Number(entry.discount) || 0));
}
function awItemCount(categories) {
  return (categories || []).reduce((s, c) => s + (c.items || []).length, 0);
}
function _ovhdLocalToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function _pcActualsForPeriod(period, payroll, expenses, overhead) {
  // A period FK alone does not prove that the expense belongs to the same job.
  const assigned = (overhead || []).filter(e => period.folderId && e.folderId === period.folderId && e.scope !== "company" && e.billingPeriodId === period.id);
  return pcActualsForPeriod(period.id, payroll, expenses, assigned, p => _isOverheadPay(p.type ? p : mapPayrollDoc(p)));
}
function OverheadDrill({ project, onBack, overheadTx, indirectTx, folderId, childMonths, ocmPct, contractAmount, allTimeOverhead, period }) {
  const h = React.createElement;
  const [adding, setAdding] = React.useState(false);
  const [form, setForm] = React.useState({ category: "", amount: "", date: _ovhdLocalToday(), description: "", billingPeriodId: "" });
  const periods = (childMonths || []).filter(p => folderId && p.folderId === folderId);
  const defaultPeriodId = _ovhdDefaultPeriodId(periods);
  const periodContextRef = React.useRef(null);
  periodContextRef.current = { folderId, periods };
  // previewRef is declared below with the receipt state; by unmount it exists.
  React.useEffect(() => () => { periodContextRef.current = null; previewRef.current.forEach((u) => { try { if (u) URL.revokeObjectURL(u); } catch (_) {} }); }, []);
  const billingPeriodId = periods.some(p => p.id === form.billingPeriodId) ? form.billingPeriodId : null;
  React.useEffect(() => {
    if (form.billingPeriodId && !billingPeriodId) setForm(current => ({ ...current, billingPeriodId: "" }));
  }, [folderId, childMonths, form.billingPeriodId, billingPeriodId]);
  const periodLabel = id => {
    const period = periods.find(p => p.id === id);
    return period ? (period.name || [period.month, period.year].filter(Boolean).join(" ") || period.id) : "Unallocated";
  };
  const periodName = row => periodLabel(row.fromPayroll ? row.projectId : row.billingPeriodId);
  // The billing period answers itself (see _ovhdDefaultPeriodId) and stays collapsed
  // to a line of text, so the common entry asks for nothing. "Change" opens the
  // picker for the costs the default gets wrong — rent and anything else spanning
  // the whole job, which belongs in Unallocated.
  const [periodOpen, setPeriodOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  // Receipt photos (0123): several per expense. keptReceipts = saved photos still
  // on the entry (an edit can remove some); receiptFiles = picked, uploaded on Save.
  const [receiptFiles, setReceiptFiles] = React.useState([]);
  const [keptReceipts, setKeptReceipts] = React.useState([]);
  const MAX_RECEIPTS = 10;
  // Drop zone highlight, and on-screen previews of picked photos (object URLs —
  // nothing is uploaded until Save). A preview is let go as soon as its file
  // leaves the list: removed, saved, or the form closed.
  const [dragOver, setDragOver] = React.useState(false);
  const previewRef = React.useRef(new Map());
  previewRef.current.forEach((u, f) => {
    if (receiptFiles.indexOf(f) < 0) { try { if (u) URL.revokeObjectURL(u); } catch (_) {} previewRef.current.delete(f); }
  });
  const previewOf = (f) => {
    if (previewRef.current.has(f)) return previewRef.current.get(f);
    let u = "";
    try { if (f && /^image\//.test(f.type || "") && typeof URL !== "undefined" && URL.createObjectURL) u = URL.createObjectURL(f); } catch (_) { u = ""; }
    previewRef.current.set(f, u);
    return u;
  };
  // Same rules as overhead-module.js (_ovhdReceiptsOf / _ovhdReceiptFields): the
  // list holds every photo, receiptUrl the first; an entry with one photo (or
  // none) and no list yet writes receiptUrl only, exactly as before 0123.
  // Read through overhead-module.js's one reader, which keeps only this project's
  // own overheadReceipts/ stored-file URLs (a javascript: link a staff account
  // typed into the column is dropped). Without it, show no receipt at all.
  const ovhdReceiptsOf = (row) => window.OverheadReceipts && typeof window.OverheadReceipts.of === "function" ? window.OverheadReceipts.of(row) : [];
  const receiptFields = (receipts, row) => {
    const had = !!(row && Array.isArray(row.receiptImages) && row.receiptImages.length);
    const out = { receiptUrl: receipts[0] || "" };
    if (receipts.length > 1 || had) out.receiptImages = receipts.length ? receipts.slice() : null;
    return out;
  };
  const addReceiptFiles = (files) => {
    const room = MAX_RECEIPTS - keptReceipts.length - receiptFiles.length;
    if (files.length > room) alert("Up to " + MAX_RECEIPTS + " receipt photos per expense — only the first " + Math.max(0, room) + " were added.");
    if (room > 0) setReceiptFiles(receiptFiles.concat(files.slice(0, room)));
  };
  // Set while editing an existing row — the same modal serves add and edit.
  const [editingId, setEditingId] = React.useState(null);
  // The search box and dates: display filters only. The total, the tiles and the allowance
  // count every entry on the page, whatever is listed.
  const [searchQuery, setSearchQuery] = React.useState("");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const [when, setWhen] = React.useState("all");             // all | YYYY-MM | pick (dateFrom to dateTo)
  const [kind, setKind] = React.useState("");                // the tile pressed (OVH_KINDS), "" = everything
  const [cat, setCat] = React.useState("");                  // one name inside that group
  const [limit, setLimit] = React.useState(OVH_PAGE);
  const [openRow, setOpenRow] = React.useState("");          // phone: the entry whose buttons are open
  const [alText, setAlText] = React.useState(null);          // the allowance being typed; null = not typing
  const [alNote, setAlNote] = React.useState("");
  const [alBusy, setAlBusy] = React.useState(false);
  const colsRef = React.useRef(null), listRef = React.useRef(null), titleRef = React.useRef(null), kindSeen = React.useRef("");
  // Paid from (0122): only the main owner may say a staff buyer's petty cash paid
  // it. Sent only when the choice is shown and changed (an add sends it only for
  // petty cash), so an edit by anyone else never clears it; the server checks it
  // again. It still counts once in Overhead.
  // The buyer list is read each time the form opens (Add / Edit), never on mount.
  const [pcBuyers, setPcBuyers] = React.useState([]);
  const loadPcBuyers = () => { if (window.DacsPettyCash) window.DacsPettyCash.loadBuyers().then((b) => setPcBuyers(b)); };
  const pcOpts = window.DacsPettyCash
    ? window.DacsPettyCash.choices({ role: window.currentUserRole, mainOwner: !!window.currentStockMainOwner, canBuy: !!window.currentCanBuy, buyers: pcBuyers, overhead: true })
    : [];
  const pcShown = pcOpts.length > 1;
  const closeModal = () => { setAdding(false); setEditingId(null); setReceiptFiles([]); setKeptReceipts([]); };
  // Overhead = the support people (payroll tagged Overhead / Indirect Labor) + the
  // site operating costs. The payroll rows are read-only here — they are edited in
  // Expenses → Payroll, so they carry no delete button.
  const indirectRows = (indirectTx || []).map((p) => ({
    id: p.id,
    projectId: p.projectId,
    category: p.role ? p.role : "Indirect Labor",
    amount: Number(p.amount) || 0,
    date: p.date || "",
    description: p.name || "",
    fromPayroll: true,
    pettyCashBy: p.pettyCashBy || null
  }));
  const allTx = [...indirectRows, ...overheadTx].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  // Suggestions = site operating-cost presets + every category already used on this
  // project's overhead expenses, so a category typed once is offered from then on.
  const OVHD_CAT_PRESETS = ["Electricity", "Water", "Internet", "Rent", "Transportation", "Fuel", "Equipment Rental", "Temporary Utilities", "Site Office Expenses", "Safety Equipment", "Permits & Fees", "Security", "Office Supplies", "Miscellaneous"];
  const catSuggestions = Array.from(new Set(OVHD_CAT_PRESETS.concat(overheadTx.map((x) => x.category).filter(Boolean)))).sort();
  const total = allTx.reduce((s2, x) => s2 + (Number(x.amount) || 0), 0);
  const count = allTx.length;
  // ---- the groups, worked out on screen from the category name (_ovhKindId), never saved ----
  const entries = allTx.map((x) => ({ ...x, kind: x.fromPayroll ? "pay" : _ovhKindId(x.category) }));
  const sumOf = (list) => list.reduce((s2, x) => s2 + (Number(x.amount) || 0), 0);
  const tiles = OVH_KINDS.map((k) => { const list = entries.filter((x) => x.kind === k.id); return { ...k, n: list.length, amt: sumOf(list) }; })
    .filter((k) => k.n).sort((a, b) => (a.id === "else") - (b.id === "else") || b.amt - a.amt);
  const picked = tiles.find((k) => k.id === kind) || null;   // null too when its last entry was just deleted
  const inGroup = picked ? entries.filter((x) => x.kind === picked.id) : entries;
  // The names inside the group, biggest first; names that differ only in capital letters are one.
  const nameKey = (x) => String(x.category || "").trim().toLowerCase();
  const names = (() => {
    const m = {};
    if (picked) inGroup.forEach((x) => { const n = m[nameKey(x)] || (m[nameKey(x)] = { key: nameKey(x), label: x.category, amt: 0 }); n.amt += Number(x.amount) || 0; });
    return Object.values(m).sort((a, b) => b.amt - a.amt);
  })();
  const nameOn = names.length > 1 && names.some((n) => n.key === cat) ? cat : "";
  const dayOf = (x) => String(x.date || "").slice(0, 10);
  const billingText = (x) => { const p = periodName(x); return p === "Unallocated" ? "Not in a billing" : p + " billing"; };
  // The words under an entry's name. The search reads the same words.
  const tagsOf = (x) => [x.fromPayroll ? "From Payroll" : "", x.pettyCashBy ? _pcTag(x.pettyCashBy) : "",
    !_staff() && !x.fromPayroll && !ovhdReceiptsOf(x).length ? "No receipt" : ""];
  // ---- what is listed: the group, then its name, the search box and the dates ----
  const filterOn = !!(nameOn || searchQuery.trim() || (when === "pick" ? dateFrom || dateTo : when !== "all"));
  const shownTx = (() => {
    let result = nameOn ? inGroup.filter((x) => nameKey(x) === nameOn) : inGroup;
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      // Amounts too: "2718", "2,718", "₱ 2,718.00" all find ₱2,718 — for owner
      // accounts only. Staff see a share of overhead, never the pesos, so searching
      // a number must not find a row for them either.
      const num = q.replace(/[₱,\s]/g, "").replace(/^php/, "");
      const amountQuery = !_staff() && /^\d+(\.\d*)?$/.test(num) ? num.replace(/\.$/, "") : "";
      const amountMatches = (x) => {
        if (!amountQuery) return false;
        const a = Number(x.amount) || 0;
        return String(a).includes(amountQuery) || a.toFixed(2).includes(amountQuery);
      };
      result = result.filter((x) => [x.category, x.description, periodName(x), billingText(x)].concat(tagsOf(x))
        .some((s) => String(s || "").toLowerCase().includes(q)) || amountMatches(x));
    }
    if (when !== "all" && when !== "pick") result = result.filter((x) => dayOf(x).slice(0, 7) === when);
    if (when === "pick" && (dateFrom || dateTo)) {
      // Picked backwards (To before From)? Read it as the same range. Both row kinds
      // carry the day as YYYY-MM-DD already.
      const [lo, hi] = dateFrom && dateTo && dateFrom > dateTo ? [dateTo, dateFrom] : [dateFrom, dateTo];
      result = result.filter((x) => { const k = dayOf(x); return !!k && (!lo || k >= lo) && (!hi || k <= hi); });
    }
    return result;
  })();
  // A day is never cut in half: its total must match the rows under it.
  let listEnd = Math.min(limit, shownTx.length);
  while (listEnd && listEnd < shownTx.length && dayOf(shownTx[listEnd]) === dayOf(shownTx[listEnd - 1])) listEnd++;
  const days = [];
  shownTx.slice(0, listEnd).forEach((x) => {
    if (!days.length || days[days.length - 1].day !== dayOf(x)) days.push({ day: dayOf(x), rows: [] });
    days[days.length - 1].rows.push(x);
  });
  const esc = (v) => String(v == null ? "" : v);
  const saveEntry = async () => {
    const amt = parseFloat(String(form.amount).replace(/,/g, ""));
    const category = String(form.category || "").trim();
    if (!category) { alert("Please enter a category."); return; }
    if (isNaN(amt) || amt <= 0) { alert("Please enter a valid amount."); return; }
    if (!form.date) { alert("Please select a date."); return; }
    if (!folderId) { alert("Open a project first."); return; }
    const _pcChoice = pcShown ? (form.paidFrom || "company") : "company";
    const _pcHolder = pcShown && window.DacsPettyCash ? window.DacsPettyCash.holderFor(_pcChoice, form.pettyPerson || "", null) : null;
    const _pcProblem = pcShown && window.DacsPettyCash ? window.DacsPettyCash.problem(_pcChoice, _pcHolder, form.date) : "";
    if (_pcProblem) { alert(_pcProblem); return; }
    setSaving(true);
    try {
      const uid = window.currentDataUserId || (firebase.auth().currentUser && firebase.auth().currentUser.uid) || null;
      // Upload the photos FIRST — if storage fails we abort instead of saving an
      // expense that claims a receipt it doesn't have.
      const uploaded = [];
      for (let i = 0; i < receiptFiles.length; i++) {
        const file = receiptFiles[i];
        const extM = /\.([a-z0-9]{1,5})$/i.exec((file && file.name) || "");
        const ref = window.storage.ref("overheadReceipts/" + uid + "_" + Date.now() + "_" + i + "." + (extM ? extM[1].toLowerCase() : "jpg"));
        await ref.put(file);
        uploaded.push(await ref.getDownloadURL());
      }
      const receipts = keptReceipts.concat(uploaded);
      // Upload can outlive a render or the folder drill itself. Validate again
      // against current membership before either write, with no await in between.
      const latest = periodContextRef.current;
      const savedBillingPeriodId = latest && latest.folderId === folderId && latest.periods.some(p => p.id === form.billingPeriodId)
        ? form.billingPeriodId : null;
      if (editingId) {
        // Edit: never blank an existing receipt just because no new file was
        // staged, and leave userId / scope / createdAt as they were.
        const patch = { category, amount: amt, date: form.date, description: form.description || "", billingPeriodId: savedBillingPeriodId, ...(pcShown && _pcHolder !== (form.pcOpened || null) && { pettyCashBy: _pcHolder }) };
        if (_pcHolder) patch.status = "paid";
        const existing = overheadTx.find(x => x.id === editingId);
        const history = Array.isArray(existing?.history) ? existing.history.slice() : [];
        const changed = [];
        if ((existing?.billingPeriodId || null) !== savedBillingPeriodId) changed.push("billingPeriodId");
        // Receipt fields are written only when the photos changed — an edit that
        // leaves them alone never touches them.
        const before = ovhdReceiptsOf(existing);
        if (before.length !== receipts.length || before.some((u, i) => u !== receipts[i])) {
          Object.assign(patch, receiptFields(receipts, existing));
          changed.push("receipts");
        }
        if (changed.length) {
          history.push({ fields: changed, at: new Date().toISOString(), note: "Edited: " + changed.join(", ") });
          patch.history = history;
        }
        await db.collection("overheadExpenses").doc(editingId).update(patch);
      } else {
        await db.collection("overheadExpenses").add({
          userId: uid,
          // scope is explicit so the admin Overhead page doesn't have to infer it.
          // status is NOT set for a company payment: the drill never asks whether the bill
          // was paid, so it defaults to 'pending' and is settled on the Overhead page.
          // Paid from petty cash (0122) means it was paid: status 'paid'.
          folderId, scope: "project", billingPeriodId: savedBillingPeriodId,
          category, amount: amt, date: form.date, description: form.description || "",
          ...receiptFields(receipts, null),
          ...(_pcHolder && { pettyCashBy: _pcHolder, status: "paid" }),
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      }
      setAdding(false);
      setEditingId(null);
      setForm({ category: "", amount: "", date: _ovhdLocalToday(), description: "", billingPeriodId: defaultPeriodId });
      setReceiptFiles([]);
      setKeptReceipts([]);
    } catch (err) { alert("Save failed: " + (window.DacsPettyCash && window.DacsPettyCash.errorText(err) || err.message || err)); }
    setSaving(false);
  };
  // Payroll rows live in the `payroll` collection and are edited by the Expenses
  // → Payroll modal. That modal is global (expenses-module.js) and its markup is
  // in admin.html, so it opens straight over this drill — no view switch needed.
  const editPayrollRow = (id) => {
    if (_staff()) return;
    if (typeof window.openEditPayrollModal !== "function") {
      alert("The payroll editor isn't loaded. Open Expenses → Payroll to edit this entry.");
      return;
    }
    window.openEditPayrollModal(id);
  };
  // Payroll-sourced rows are edited in Expenses → Payroll, never here.
  const openEdit = (x) => {
    if (_staff()) return;
    setForm({
      category: x.category || "",
      amount: String(x.amount == null ? "" : x.amount),
      date: x.date || _ovhdLocalToday(),
      description: x.description || "",
      billingPeriodId: periods.some(p => p.id === x.billingPeriodId) ? x.billingPeriodId : "",
      paidFrom: x.pettyCashBy ? "petty_cash" : "company", pettyPerson: x.pettyCashBy || "", pcOpened: x.pettyCashBy || null
    });
    loadPcBuyers();
    setReceiptFiles([]);
    setKeptReceipts(ovhdReceiptsOf(x));
    setPeriodOpen(false);
    setEditingId(x.id);
    setAdding(true);
  };
  const delEntry = async (id) => {
    if (!confirm("Delete this overhead expense?")) return;
    // Soft delete — matches the admin Overhead page, which keeps the audit trail
    // and filters `deletedAt` on read. A hard delete here would destroy that history.
    try {
      await db.collection("overheadExpenses").doc(id).update({
        deletedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    } catch (err) { alert("Delete failed: " + (err.message || err)); }
  };

  // ---- small parts ----
  const icon = (d, size, weight) => h("svg", { width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    strokeWidth: weight || 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, h("path", { d }));
  const php = (n) => "₱ " + peso(n);
  const nEntries = (n) => n + (n === 1 ? " entry" : " entries");
  const share = (n) => { const p = total > 0 ? n / total * 100 : 0; return p > 0 && p < 1 ? "Under 1%" : Math.round(p) + "%"; };
  const asDate = (day) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
  const monthName = (d, style) => d.toLocaleDateString("en-US", { month: style || "long" });
  const dayTitle = (day) => { const d = asDate(day); return d ? d.toLocaleDateString("en-US", { weekday: "long" }) + ", " + d.getDate() + " " + monthName(d) + " " + d.getFullYear() : day || "No date"; };
  const shortDay = (day, year) => { const d = asDate(day); return d ? d.getDate() + " " + monthName(d, "short") + (year ? " " + d.getFullYear() : "") : day; };
  const dated = entries.map(dayOf).filter(Boolean), newest = dated[0], oldest = dated[dated.length - 1];
  const span = !dated.length ? "" : newest === oldest ? ", " + shortDay(newest, true)
    : ", " + shortDay(oldest, oldest.slice(0, 4) !== newest.slice(0, 4)) + " to " + shortDay(newest, true);
  const allTime = period == null || period === "All Time";
  // Every change of what is listed starts the list from its top again.
  const list = (change) => (value) => { change(value); setLimit(OVH_PAGE); setOpenRow(""); };
  const pickKind = list((id) => { setKind(id); setCat(""); });

  // ---- the total and the tiles: every entry on the page, whatever is searched ----
  // Staff see each group's share of the overhead, never a peso and never a share of the contract.
  const totalCard = h("button", { type: "button", className: "ovh-all", "aria-pressed": !picked, onClick: () => pickKind("") },
    h("span", { className: "ovh-all-main" },
      h("span", { className: "ovh-all-label" }, _staff() ? "Overhead" : "Total overhead", allTime ? " so far" : ", " + period),
      h("span", { className: "ovh-total" }, _staff() ? nEntries(count) : php(total))),
    h("span", { className: "ovh-all-sub" }, _staff() ? span.slice(2) : nEntries(count) + span));
  const RING = 2 * Math.PI * 23;
  const tile = (k) => {
    const on = !!picked && picked.id === k.id;
    return h("button", { key: k.id, type: "button", className: "ovh-tile" + (on ? " on" : ""), "aria-pressed": on, onClick: () => pickKind(on ? "" : k.id) },
      h("span", { className: "ovh-ring", "aria-hidden": "true" },
        h("svg", { width: 52, height: 52, viewBox: "0 0 52 52", fill: "none", strokeWidth: 4 },
          h("circle", { cx: 26, cy: 26, r: 23, stroke: "#DCE6DF" }),
          h("circle", { cx: 26, cy: 26, r: 23, stroke: "currentColor", strokeDasharray: (total > 0 ? Math.min(1, k.amt / total) * RING : 0).toFixed(1) + " " + RING.toFixed(1) })),
        icon(k.icon, 21)),
      h("span", { className: "ovh-ttext" },
        h("span", { className: "ovh-tname" }, k.name),
        h("span", { className: "ovh-tamt" }, _staff() ? share(k.amt) : php(k.amt)),
        h("span", { className: "ovh-tshare" }, _staff() ? "of overhead" : share(k.amt) + " of overhead")));
  };

  // ---- overhead allowance: what the contract priced for overhead vs what was spent, over EVERY date (_ocmStatus) ----
  const ocm = _ocmStatus(contractAmount, ocmPct, allTimeOverhead);
  const alTyping = alText !== null;
  const alValue = () => { const s2 = String(alText || "").replace(/[,%\s]/g, ""); return s2 === "" ? 0 : Number(s2); };
  const openAllowance = () => { setAlText(Number(ocmPct) > 0 ? String(ocmPct) : ""); setAlNote(""); };
  const closeAllowance = () => { setAlText(null); setAlNote(""); };
  const saveAllowance = async () => {
    const n = alValue();
    if (_staff() || alBusy) return;
    if (!(n >= 0 && n <= 100)) { setAlNote("Enter a number from 0 to 100."); return; }
    if (n === (Number(ocmPct) || 0)) { closeAllowance(); return; }
    setAlBusy(true);
    try {
      await db.collection("folders").doc(folderId).update({ ocmPct: n });
      closeAllowance();
    } catch (err) { setAlNote("Not saved: " + (err.message || err)); }
    setAlBusy(false);
  };
  const alHint = () => {
    const n = alValue();
    if (alNote) return alNote;
    if (n > 0 && n <= 100) return "That is " + php(contractAmount * n / 100) + " of the " + php(contractAmount) + " contract.";
    return ocm ? "Leave it empty to remove the allowance." : "Most jobs use 8% to 12%.";
  };
  const allowance = _staff() ? null : h("div", { className: "ovh-allow" },
    alTyping ? h(React.Fragment, null,
        h("label", { htmlFor: "ovhAllowance", className: "ovh-atitle" }, "Overhead allowance, percent of the contract"),
        h("div", { className: "ovh-apick" },
          h("input", { id: "ovhAllowance", className: "lbr-kind", type: "text", inputMode: "decimal", autoFocus: true, autoComplete: "off", placeholder: "0",
            "aria-label": "Overhead allowance, percent of the contract", "aria-describedby": "ovhAllowanceHint", value: alText,
            onChange: (e) => { setAlText(e.target.value); setAlNote(""); },
            onKeyDown: (e) => { if (e.key === "Enter") saveAllowance(); if (e.key === "Escape") closeAllowance(); } }),
          [8, 10, 12].map((n) => h("button", { key: n, type: "button", className: "lbr-btn", onClick: () => { setAlText(String(n)); setAlNote(""); } }, n + "%"))),
        h("p", { id: "ovhAllowanceHint", className: alNote ? "neg" : null, "aria-live": "polite" }, alHint()),
        h("div", { className: "ovh-apick" },
          h("button", { type: "button", className: "lbr-btn go", disabled: alBusy, onClick: saveAllowance }, alBusy ? "Saving…" : "Save"),
          h("button", { type: "button", className: "lbr-btn", onClick: closeAllowance }, "Cancel")))
    : ocm ? h(React.Fragment, null,
        h("div", { className: "ovh-ahead" },
          h("h3", { className: "ovh-atitle" }, "Overhead allowance, " + ocm.pct + "% of the contract"),
          h("button", { type: "button", className: "lbr-link", onClick: openAllowance }, "Change")),
        h("p", { className: "ovh-verdict" + (ocm.over ? " neg" : "") }, ocm.over ? php(ocm.spent - ocm.allowance) + " over" : php(ocm.remaining) + " left"),
        h("div", { className: "ovh-bar" + (ocm.over ? " neg" : ""), "aria-hidden": "true" }, h("i", { style: { width: Math.min(ocm.usedPct, 100).toFixed(1) + "%" } })),
        h("p", null, "Allowed " + php(ocm.allowance) + ", spent " + php(ocm.spent) + "." + (!ocm.over && ocm.usedPct > 85 ? " Almost used up." : "")
          + (allTime ? "" : " This counts every date.")))
    : h(React.Fragment, null,
        h("h3", { className: "ovh-atitle" }, "Overhead allowance"),
        Number(contractAmount) > 0 ? h(React.Fragment, null,
            h("p", null, "Not set yet. Enter how much of the contract is meant for overhead, and this page will tell you if you go over."),
            h("button", { type: "button", className: "lbr-btn", onClick: openAllowance }, "Set allowance"))
          : h("p", null, "This project has no contract amount yet, so there is nothing to compare the overhead with.")));

  // ---- one entry ----
  // Owner accounts only have buttons. Payroll rows carry a worker, a labor type and a
  // government contribution this form knows nothing about, so they open in the payroll
  // editor, and are never deleted here. One photo opens as before; several open the
  // receipt viewer (0123). On a phone the dots open the entry's own buttons, with words.
  const row = (x) => {
    const pics = _staff() || x.fromPayroll ? [] : ovhdReceiptsOf(x), open = openRow === x.id;
    const which = esc(x.category) + ", " + shortDay(dayOf(x), true) + (_staff() ? "" : ", " + php(x.amount));
    const act = (word, ic, title, go, cls) => h("button", { type: "button", className: "ovh-act" + (cls || ""), title, "aria-label": title + ", " + which, onClick: go },
      icon(LBR_ICONS[ic]), h("span", { className: "ovh-word" }, word));
    const photo = !pics.length ? null
      : pics.length > 1 ? h("button", { type: "button", className: "ovh-act ovh-photo", title: "View " + pics.length + " receipts", "aria-label": "View " + pics.length + " receipts, " + which,
          onClick: (ev) => { if (window.OverheadReceipts && window.OverheadReceipts.open) window.OverheadReceipts.open(pics, "Receipts — " + (x.category || "Overhead"), ev.currentTarget); else window.open(pics[0], "_blank"); } },
          icon(LBR_ICONS.photo), h("span", { className: "ovh-word" }, "Receipts"), h("span", { className: "ovh-num" }, pics.length))
      : h("a", { className: "ovh-act ovh-photo", href: pics[0], target: "_blank", rel: "noopener noreferrer", title: "View receipt", "aria-label": "View receipt, " + which },
          icon(LBR_ICONS.photo), h("span", { className: "ovh-word" }, "Receipt"));
    const k = OVH_KINDS.find((o) => o.id === x.kind);
    return h("li", { key: x.id, className: "ovh-row" + (open ? " open" : "") },
      h("span", { className: "ovh-ic", "aria-hidden": "true" }, icon(k.icon, 17)),
      h("span", { className: "ovh-what" },
        h("span", { className: "ovh-cat" }, esc(x.category)),
        h("span", { className: "ovh-sub" }, [x.description].concat(tagsOf(x), billingText(x)).filter(Boolean).join(" · "))),
      h("span", { className: "ovh-amt" }, _staff() ? share(x.amount) : php(x.amount)),
      _staff() ? null : h("button", { type: "button", className: "ovh-dots", "aria-label": "Buttons for " + which, "aria-expanded": open, onClick: () => setOpenRow(open ? "" : x.id) }, icon(LBR_ICONS.dots, 18)),
      _staff() ? null : h("span", { className: "ovh-acts" }, photo,
        x.fromPayroll ? act("Edit", "pencil", "Edit in Payroll", () => editPayrollRow(x.id), " ovh-edit") : act("Edit", "pencil", "Edit", () => openEdit(x), " ovh-edit"),
        x.fromPayroll ? null : act("Delete", "trash", "Delete", () => delEntry(x.id), " ovh-del")));
  };

  // ---- the list ----
  const months = Array.from(new Set(dated.map((d) => d.slice(0, 7)).concat(when === "all" || when === "pick" ? [] : when))).sort().reverse();
  const monthLabel = (m) => { const d = asDate(m + "-01"); return d ? monthName(d) + " " + d.getFullYear() : m; };
  const left = shownTx.length - listEnd;
  const listPanel = h("section", { className: "ovh-list", ref: listRef, "aria-labelledby": "ovhListTitle" },
    h("div", { className: "ovh-lhead" },
      h("div", { className: "ovh-lrow" },
        h("div", null,
          h("h3", { id: "ovhListTitle", className: "ovh-ltitle", tabIndex: -1, ref: titleRef }, picked ? picked.name : "All entries"),
          h("p", { className: "ovh-ltext", "aria-live": "polite" }, (filterOn ? "Showing " : "") + nEntries(shownTx.length) + (_staff() ? "" : ", " + php(sumOf(shownTx))) + ", newest first")),
        picked ? h("button", { type: "button", className: "lbr-btn", onClick: () => pickKind("") }, "Show all entries") : null),
      h("div", { className: "ovh-find" },
        h("label", { className: "lbr-search" }, icon("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5"),
          h("input", { type: "search", "aria-label": "Search overhead", placeholder: _staff() ? "Search a name or billing" : "Search a name or amount", value: searchQuery, onChange: (e) => list(setSearchQuery)(e.target.value) })),
        names.length > 1 ? h("select", { className: "lbr-kind ovh-names", "aria-label": "Name", value: nameOn, onChange: (e) => list(setCat)(e.target.value) },
          h("option", { value: "" }, "All names"), names.map((n) => h("option", { key: n.key, value: n.key }, n.label + (_staff() ? "" : ", " + php(n.amt))))) : null,
        h("select", { className: "lbr-kind", "aria-label": "Dates", value: when, onChange: (e) => list(setWhen)(e.target.value) },
          h("option", { value: "all" }, "All dates"), months.map((m) => h("option", { key: m, value: m }, monthLabel(m))), h("option", { value: "pick" }, "Choose dates"))),
      when === "pick" ? h("div", { className: "ovh-find" },
        [["From", dateFrom, setDateFrom, { max: dateTo || undefined }], ["To", dateTo, setDateTo, { min: dateFrom || undefined }]].map(([word, value, set, bound]) =>
          h("label", { key: word, className: "ovh-date" }, word, h("input", { type: "date", className: "lbr-kind", "aria-label": word + " date", value, ...bound, onChange: (e) => list(set)(e.target.value) })))) : null),
    days.map((d) => h("div", { key: d.day || "none", className: "ovh-day" },
      h("h3", null, h("span", null, dayTitle(d.day)), _staff() ? null : h("span", { className: "ovh-dayamt" }, php(sumOf(d.rows)))),
      h("ul", null, d.rows.map(row)))),
    left > 0 ? h("div", { className: "ovh-more" }, h("button", { type: "button", className: "lbr-btn", onClick: () => setLimit(listEnd + 20) }, left > 20 ? "Show 20 more" : "Show the last " + left)) : null,
    shownTx.length ? null : h("p", { className: "ovh-none" }, count ? "Nothing matches. Try another word, or choose All dates."
      : (allTime ? "No overhead yet." : "No overhead for " + period + ".") + (_staff() ? "" : " Press “Add expense” to record one.")));

  // Where the columns do not fit side by side, a pressed tile takes the whole screen
  // (.picked): bring the list to the top, or the tiles when going back to everything.
  React.useEffect(() => {
    if (kindSeen.current === kind) return;
    kindSeen.current = kind;
    const at = kind ? listRef.current : colsRef.current, now = document.activeElement;
    if (titleRef.current && (!now || now === document.body || !now.offsetParent)) titleRef.current.focus({ preventScroll: true });
    const top = at ? at.getBoundingClientRect().top : 0;
    if (top < 0 || top > window.innerHeight * 0.7) at.scrollIntoView({ block: "start" });
  }, [kind]);

  // ── Add / Edit form — the owner's "Overhead Expense Modal" design (Design canvas,
  // 26 Nov 2026): a fixed header and footer around a scrolling body, two fields to a
  // row, quick-pick categories, a photo drop zone with thumbnails, and a bottom sheet
  // on a phone. Every style is an .ovx-* class in css/dacs-portal.css so the phone
  // layout can restack it. Owner accounts only — staff never open it.
  const ovxIcon = (paths, cls, size) => h("svg", { className: cls || null, width: size || 18, height: size || 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", focusable: "false" },
    [].concat(paths).map((d, i) => h("path", { key: i, d })));
  const OVX_X = ["M6 6l12 12", "M18 6L6 18"];
  const field = (label, control, htmlFor) => h("div", { className: "ovx-field" },
    h("label", { htmlFor: htmlFor || undefined, className: "ovx-label" }, label), control);
  const opt = () => h("span", { className: "ovx-opt" }, "(optional)");
  const selWrap = (control) => h("div", { className: "ovx-selwrap" }, control, ovxIcon("M6 9l6 6 6-6", "ovx-chev"));

  // Quick picks under Category: this project's own most recent categories first,
  // then common ones, five in all. A pick only fills the box — any text still goes.
  const quickCats = [];
  const addQuickCat = (c) => { c = String(c || "").trim(); if (c && quickCats.length < 5 && !quickCats.some((q) => q.toLowerCase() === c.toLowerCase())) quickCats.push(c); };
  overheadTx.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "")).forEach((x) => addQuickCat(x.category));
  ["Electricity", "Water", "Internet", "Fuel", "Office Supplies"].forEach(addQuickCat);
  const catPicked = String(form.category || "").trim().toLowerCase();

  const receiptCount = keptReceipts.length + receiptFiles.length;
  const receiptsFull = receiptCount >= MAX_RECEIPTS;
  const isPdfUrl = (u) => /\.pdf($|[?#])/i.test(String(u || ""));
  // A dropped file is checked here: the picker's accept list does not apply to drops.
  const dropFiles = (ev) => {
    ev.preventDefault();
    setDragOver(false);
    if (receiptsFull) { alert("That's " + MAX_RECEIPTS + " receipt photos already — remove one to add another."); return; }
    const all = Array.from((ev.dataTransfer && ev.dataTransfer.files) || []);
    const ok = all.filter((f) => /^image\//.test(f.type || "") || f.type === "application/pdf" || /\.pdf$/i.test(f.name || ""));
    if (ok.length < all.length) alert("Only photos and PDFs can be attached — " + (all.length - ok.length) + (all.length - ok.length === 1 ? " file was" : " files were") + " left out.");
    if (ok.length) addReceiptFiles(ok);
  };
  // A saved photo's link is signed by supabase-config.js §11b after it appears, so
  // the first load can fail; the tile shows its name until the signed one loads.
  const thumbLoaded = (ev) => { const a = ev.currentTarget.parentNode; if (a && a.classList) a.classList.remove("broken"); };
  const thumbFailed = (ev) => { const a = ev.currentTarget.parentNode; if (a && a.classList) a.classList.add("broken"); };
  const thumbs = receiptCount ? h("div", { className: "ovx-thumbs" },
    keptReceipts.map((u, i) => {
      const pdf = isPdfUrl(u), name = "Saved " + (pdf ? "PDF" : "photo") + " " + (i + 1);
      return h("div", { key: "k" + i, className: "ovx-thumb" },
        h("a", { href: u, target: "_blank", rel: "noopener noreferrer", title: "Open " + name.replace(/^Saved/, "saved"), className: "ovx-thumb-link" + (pdf ? " text" : "") },
          pdf ? null : h("img", { src: u, alt: "", onLoad: thumbLoaded, onError: thumbFailed }), name),
        h("button", { type: "button", className: "ovx-thumb-x", title: "Remove saved photo " + (i + 1), "aria-label": "Remove " + name.replace(/^Saved/, "saved"), onClick: () => setKeptReceipts(keptReceipts.filter((_, j) => j !== i)) }, ovxIcon(OVX_X, null, 10)));
    }),
    receiptFiles.map((f, i) => {
      const name = (f && f.name) || "Photo", src = previewOf(f);
      return h("div", { key: "n" + i, className: "ovx-thumb" },
        h("span", { className: "ovx-thumb-link" + (src ? "" : " text"), title: name }, src ? h("img", { src, alt: "" }) : null, name),
        editingId ? h("span", { className: "ovx-thumb-new", "aria-hidden": "true" }, "New") : null,
        h("button", { type: "button", className: "ovx-thumb-x", title: "Remove " + name, "aria-label": "Remove " + name, onClick: () => setReceiptFiles(receiptFiles.filter((_, j) => j !== i)) }, ovxIcon(OVX_X, null, 10)));
    })) : null;

  const modal = adding && !_staff() ? h("div", { className: "ovx-overlay",
      onClick: (ev) => { if (ev.target === ev.currentTarget) closeModal(); },
      onKeyDown: (ev) => { if (ev.key === "Escape") closeModal(); },
      // A file dropped beside the drop zone must not make the browser open it — that would lose the form.
      onDragOver: (ev) => ev.preventDefault(), onDrop: (ev) => ev.preventDefault() },
    h("div", { className: "ovx-box", role: "dialog", "aria-modal": "true", "aria-labelledby": "ovhdDrillTitle" },
      h("div", { className: "ovx-grab", "aria-hidden": "true" }),
      h("div", { className: "ovx-head" },
        h("div", { className: "ovx-head-text" },
          h("div", { className: "ovx-eyebrow" }, ["Overhead", project && project.name, project && project.code].filter(Boolean).join(" · ")),
          h("h2", { id: "ovhdDrillTitle", className: "ovx-title" }, editingId ? "Edit Overhead Expense" : "Add Overhead Expense"),
          // 0147: who entered it — the database stamps it; a label only, no peso.
          editingId && window.InputtedBy ? h("div", { className: "dacs-inputted-by", style: { fontSize: 12, color: "#6b7280", marginTop: 4 } },
            h("span", { style: { fontWeight: 600, color: "#4b5563" } }, "Inputted By: "), InputtedBy.text(overheadTx.find((x) => x.id === editingId))) : null),
        h("button", { type: "button", className: "ovx-x", "aria-label": "Close", title: "Close", onClick: closeModal }, ovxIcon(OVX_X))),
      h("div", { className: "ovx-body" },
        // Free text + suggestions for the category. The old "Indirect Support
        // (Supervisor/Foreman/Admin/Engineer)" shortcut is gone on purpose: those
        // people are paid through Expenses -> Payroll as Overhead / Indirect Labor and
        // already flow into this total. Recording them here too would count them twice.
        h("div", { className: "ovx-note" },
          ovxIcon(["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z", "M12 11v5", "M12 8h.01"]),
          h("div", null, "Costs that span the whole job (rent, permits, security) go in ", h("strong", null, "Unallocated"),
            ". Coordinator, supervision and procurement pay goes in ", h("strong", null, "Expenses → Payroll"), " (Overhead / Indirect Labor), not here.")),
        h("div", { className: "ovx-row2" },
          field("Billing period", periodOpen
            ? selWrap(h("select", { id: "ovhdDrillBillingPeriod", name: "billingPeriodId", value: billingPeriodId || "", onChange: ev => setForm({ ...form, billingPeriodId: ev.target.value }), className: "ovx-in" },
                h("option", { value: "" }, "Unallocated"), periods.map(p => h("option", { key: p.id, value: p.id }, p.name || [p.month, p.year].filter(Boolean).join(" ") || p.id))))
            : h("div", { className: "ovx-sum" },
                h("span", { id: "ovhdDrillBillingPeriodLabel", className: "ovx-sum-val" }, periodLabel(billingPeriodId)),
                h("button", { type: "button", id: "ovhdDrillBillingPeriodChange", className: "ovx-sum-btn", onClick: () => setPeriodOpen(true) }, "Change")),
            periodOpen ? "ovhdDrillBillingPeriod" : null),
          field("Date", h("input", { id: "ovhdDrillDate", type: "date", value: form.date, onChange: (ev) => setForm({ ...form, date: ev.target.value }), className: "ovx-in" }), "ovhdDrillDate")),
        field("Category", h(React.Fragment, null,
          selWrap(h("input", {
            id: "ovhdDrillCategory", type: "text", list: "ovhdDrillCatList", value: form.category, autoComplete: "off",
            onChange: (ev) => setForm({ ...form, category: ev.target.value }),
            placeholder: "Type or pick a category…", className: "ovx-in"
          })),
          h("datalist", { id: "ovhdDrillCatList" }, catSuggestions.map((c) => h("option", { key: c, value: c }))),
          h("div", { className: "ovx-chips" },
            h("span", { className: "ovx-chips-lbl" }, "Quick pick:"),
            quickCats.map((c) => h("button", { key: c, type: "button", className: "ovx-chip" + (catPicked === c.toLowerCase() ? " on" : ""), "aria-pressed": catPicked === c.toLowerCase() ? "true" : "false", onClick: () => setForm({ ...form, category: c }) }, c)))), "ovhdDrillCategory"),
        h("div", { className: "ovx-row2" },
          field("Amount", h("div", { className: "ovx-amt" },
            h("span", { className: "ovx-amt-sign", "aria-hidden": "true" }, "₱"),
            h("input", { id: "ovhdDrillAmount", type: "number", inputMode: "decimal", min: "0", step: "0.01", value: form.amount, onChange: (ev) => setForm({ ...form, amount: ev.target.value }), placeholder: "0.00", className: "ovx-in ovx-in-amt" })), "ovhdDrillAmount"),
          pcShown && field("Paid from", selWrap(h("select", { id: "ovhdDrillPaidFrom", value: form.paidFrom || "company", onChange: (ev) => setForm({ ...form, paidFrom: ev.target.value, pettyPerson: form.pettyPerson || (pcBuyers[0] ? pcBuyers[0].buyer_id : "") }), className: "ovx-in" },
            pcOpts.map((o) => h("option", { key: o.value, value: o.value }, o.label)))), "ovhdDrillPaidFrom")),
        pcShown && form.paidFrom === "petty_cash" && field("Whose petty cash", selWrap(h("select", { id: "ovhdDrillPaidPerson", value: form.pettyPerson || "", onChange: (ev) => setForm({ ...form, pettyPerson: ev.target.value }), className: "ovx-in" },
          pcBuyers.map((b) => h("option", { key: b.buyer_id, value: b.buyer_id }, b.name)))), "ovhdDrillPaidPerson"),
        field(["Description ", opt()], h("input", { id: "ovhdDrillDescription", type: "text", value: form.description, onChange: (ev) => setForm({ ...form, description: ev.target.value }), placeholder: "e.g. June electricity bill", className: "ovx-in" }), "ovhdDrillDescription"),
        // Receipt photos (0123): several per expense. No `capture`, so a phone offers
        // the camera AND the gallery, where several can be picked at once; each pick
        // adds to the list. A desktop opens the file picker, or takes a drop.
        h("div", { className: "ovx-field" },
          h("div", { className: "ovx-label-row" },
            h("label", { htmlFor: "ovhdDrillReceipts", className: "ovx-label" }, "Receipt photos ", opt()),
            h("span", { className: "ovx-count", "aria-live": "polite" }, receiptCount + " / " + MAX_RECEIPTS)),
          h("label", { htmlFor: "ovhdDrillReceipts", className: "ovx-drop" + (dragOver ? " over" : "") + (receiptsFull ? " full" : ""),
              onDragOver: (ev) => { ev.preventDefault(); if (!dragOver) setDragOver(true); },
              onDragLeave: (ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) setDragOver(false); },
              onDrop: dropFiles },
            h("span", { className: "ovx-drop-ico" },
              ovxIcon(["M12 16V4", "M7 9l5-5 5 5", "M5 20h14"], "desk", 20),
              ovxIcon(["M3 8h3l2-3h8l2 3h3v11H3z", "M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z"], "phone", 20)),
            h("span", { className: "ovx-drop-text" },
              receiptsFull
                ? h("span", { className: "ovx-drop-main" }, "That's " + MAX_RECEIPTS + " — remove one to add another")
                : h(React.Fragment, null,
                    h("span", { className: "ovx-drop-main desk" }, "Drop photos here or ", h("span", { className: "ovx-link" }, "browse")),
                    h("span", { className: "ovx-drop-main phone" }, "Add receipt photos")),
              h("span", { className: "ovx-drop-sub desk" }, "JPG, PNG or PDF · pick several at once, up to " + MAX_RECEIPTS),
              h("span", { className: "ovx-drop-sub phone" }, "Camera or gallery · up to " + MAX_RECEIPTS)),
            h("input", {
              id: "ovhdDrillReceipts", type: "file", accept: "image/*,.pdf", multiple: true, disabled: receiptsFull, className: "ovx-file",
              onChange: (ev) => { addReceiptFiles(Array.from((ev.target && ev.target.files) || [])); try { ev.target.value = ""; } catch (_) {} }
            })),
          thumbs)),
      h("div", { className: "ovx-foot" },
        h("span", { className: "ovx-foot-note" }, ...(billingPeriodId
          ? ["Goes to ", h("strong", null, periodLabel(billingPeriodId)), " overhead"]
          : [h("strong", null, "Unallocated"), " — not attached to a billing period"])),
        h("div", { className: "ovx-foot-btns" },
          h("button", { type: "button", className: "ovx-btn", onClick: closeModal }, "Cancel"),
          h("button", { type: "button", className: "ovx-btn primary", onClick: saveEntry, disabled: saving }, saving ? "Saving…" : editingId ? "Save Changes" : "Save Expense"))))) : null;

  const openAdd = () => { if (_staff()) return; loadPcBuyers(); setEditingId(null); setReceiptFiles([]); setKeptReceipts([]); setForm({ category: "", amount: "", date: _ovhdLocalToday(), description: "", billingPeriodId: defaultPeriodId }); setPeriodOpen(false); setAdding(true); };
  // "lbr": the Labor page's title, buttons and boxes (css/expenses-mvp.css), so the two pages look alike.
  return h("section", { className: "drill lbr ovh" },
    h("button", { type: "button", className: "lbr-back", onClick: onBack }, icon("M19 12H5M12 19l-7-7 7-7", 16, 2.4), "Back to Project Control"),
    h(ExpenseInboxMount, { folderId, label: project && project.name || "", kind: "overhead" }),
    h("div", { className: "lbr-head" },
      h("div", { className: "lbr-title" }, h("h2", null, "Overhead"),
        h("p", null, [project && project.name, "The cost of running the job, besides labor and materials."].filter(Boolean).join(". "))),
      _staff() ? null : h("div", { className: "lbr-top" }, h("button", { type: "button", className: "lbr-btn go", onClick: openAdd }, icon("M12 5v14M5 12h14", 16, 2.4), "Add expense"))),
    h("div", { className: "ovh-box", ref: colsRef },
      h("div", { className: "ovh-cols" + (picked ? " picked" : "") },
        h("div", { className: "ovh-side" }, totalCard, tiles.length ? h("div", { className: "ovh-tiles", role: "group", "aria-label": "What the overhead was for" }, tiles.map(tile)) : null, allowance),
        listPanel)),
    modal);
}
// The plain groups of the Overhead page (spec 2026-12-30). Icons: Lucide 1.96, as LBR_ICONS.
const OVH_PAGE = 12;
const OVH_KINDS = [
  { id: "pay", name: "Office and supervision pay", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" },
  { id: "tax", name: "Loans, taxes and permits", icon: "M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z" },
  { id: "bills", name: "Rent, power, water and phone", icon: "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" },
  { id: "move", name: "Delivery and hauling", icon: "M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14M5 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M15 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0" },
  { id: "food", name: "Allowances and food", icon: "M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7" },
  { id: "ride", name: "Toll, gas and transport", icon: "M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2M5 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0M9 17h6M15 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0" },
  { id: "items", name: "Supplies and tools", icon: "M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73zM12 22V12M3.3 7l8.7 5 8.7-5M7.5 4.27l9 5.15" },
  { id: "else", name: "Everything else", icon: "M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0" }
];
// Which group a typed category name belongs to; the FIRST match wins, so the order matters
// ("Gas Allowance" is transport, "Load Allowance" is phone). Never saved. "pay" is not here:
// it is the Payroll rows and nothing else.
const OVH_RULES = [
  ["food", /food|\bmeals?\b|mer[iy]+enda|snack|pizza|lunch|dinner|breakfast|coffee|bihon|(drinking|mineral) water/],
  ["move", /deliver|haul|hual|lalamove|mobili[sz]ation|trucking|courier|freight|\blbc\b|pull ?-?out/],
  ["ride", /autosweep|easytrip|rfid|\btoll|\bgas\b|gasoline|diesel|\bfuel|petron|\bshell\b|caltex|transpo|\bfare\b|\bgrab\b|angkas|joyride|\btaxi|parking|\bcar\b|vehicle|nlex|slex|skyway|commut|site visit/],
  ["tax", /\bloans?\b|\bbir\b|\btax|\bitr\b|pcab|permit|licen[sc]/],
  ["items", /suppl(y|ies)|equipment|\btools?\b|machine|\bpaper|sako|tablet|\bmasks?\b|\bmaterials?\b/],
  ["bills", /\brent|electricit|utilit|meralco|maynilad|\bwater\b|internet|wi-?fi|\bload\b|phone|postpaid|prepaid|globe|pldt|converge/],
  ["food", /allowance|incentive/]
];
function _ovhKindId(category) {
  const name = String(category || "").toLowerCase(), rule = OVH_RULES.find((r) => r[1].test(name));
  return rule ? rule[0] : "else";
}
// Billing period a NEW project-overhead expense arrives pre-filled with, so the
// form does not ask a question it can answer itself. Mirrors the direct-cost
// auto-pick in expenses-module.js (handleAddExpense): the current client-funded
// billing period — highest billingNumber, falling back to the last one listed.
// A cover/president period holds no allocation and is never auto-picked. This
// only moves where the peso is SHOWN (it is in Spent either way), and the field
// stays editable — Unallocated is still the right answer for rent and anything
// else that belongs to no single period.
function _ovhdDefaultPeriodId(periods) {
  const funded = (periods || []).filter(p => p.fundingType !== "president" && (p.monthlyBudget || 0) > 0);
  if (!funded.length) return "";
  return funded.reduce((best, p) => ((p.billingNumber || 0) >= (best.billingNumber || 0) ? p : best), funded[0]).id;
}
function _awId() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
function _awNewItem() { return { id: _awId(), description: "", qty: "", unit: "", materialCost: "", laborCost: "" }; }
function _awNewCategory() { return { id: _awId(), label: "", items: [_awNewItem()] }; }
function _awEmptyDraft() { return { id: null, title: "", workDate: _ovhdLocalToday(), categories: [_awNewCategory()], discount: 0 }; }
function AdditionalWorksDrill({ project, onBack, childFolders, additionalWorksRaw, onOpenChild, folderId, period }) {
  const _awAllTime = period == null || period === "All Time";
  const h = React.createElement;
  const [editing, setEditing] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [creating, setCreating] = React.useState(null);
  const [savingNew, setSavingNew] = React.useState(false);
  const esc = (v) => String(v == null ? "" : v);

  const children = childFolders || [];
  const grandTotal = children.reduce((s, c) => s + c.revenue, 0);
  const totalSpent = children.reduce((s, c) => s + _projSpent(c), 0);

  const openAdd = () => setCreating({ title: "", workDate: _ovhdLocalToday() });
  const closeCreate = () => { if (!savingNew) setCreating(null); };
  const saveNew = async () => {
    if (!folderId) { alert("Open a project first."); return; }
    if (!creating.title || !creating.title.trim()) { alert("Please enter a name for this project."); return; }
    setSavingNew(true);
    let childId = null;
    let createdBudget = false;
    let createdAdditionalWorksId = null;
    try {
      const uid = window.currentDataUserId || (firebase.auth().currentUser && firebase.auth().currentUser.uid) || null;
      const ref = await db.collection("folders").add({
        userId: uid, name: creating.title, description: "", parentFolderId: folderId,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      childId = ref.id;
      if (window.currentUserRole === "owner") {
        await db.collection("folderBudgets").doc(childId).set({ userId: uid, totalBudget: 0 });
        createdBudget = true;
        const policy = window.PC_ALLOCATION_DEFAULTS;
        await db.collection("projectControlAllocationPolicies").doc(childId).set({
          userId: uid, directPct: Number(policy.directPct), indirectPct: Number(policy.indirectPct),
          targetMarginPct: Number(policy.targetMarginPct), updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
      }
      const additionalWorksRef = await db.collection("additionalWorks").add({
        userId: uid, folderId: ref.id, title: creating.title, workDate: creating.workDate || "",
        categories: [], discount: 0,
        createdAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      createdAdditionalWorksId = additionalWorksRef.id;
      setCreating(null);
    } catch (err) {
      if (createdAdditionalWorksId) await db.collection("additionalWorks").doc(createdAdditionalWorksId).delete().catch(() => {});
      if (childId) {
        if (createdBudget) await db.collection("folderBudgets").doc(childId).delete().catch(() => {});
        await db.collection("folders").doc(childId).delete().catch(() => {});
      }
      alert("Save failed: " + (err.message || err));
    }
    setSavingNew(false);
  };
  const openEditChild = (child) => {
    if (_staff()) return;
    const aw = (additionalWorksRaw || []).find((x) => x.folderId === child.id);
    setEditing({
      id: aw ? aw.id : null,
      childFolderId: child.id,
      title: (aw && aw.title) || child.name || "",
      workDate: (aw && aw.workDate) || _ovhdLocalToday(),
      categories: (aw && aw.categories && aw.categories.length ? aw.categories : [_awNewCategory()]).map((c) => ({ id: c.id || _awId(), label: c.label || "", items: (c.items && c.items.length ? c.items : [_awNewItem()]).map((it) => ({ id: it.id || _awId(), description: it.description || "", qty: it.qty || "", unit: it.unit || "", materialCost: it.materialCost || "", laborCost: it.laborCost || "" })) })),
      discount: (aw && aw.discount) || 0
    });
  };
  const closeModal = () => { if (!saving) setEditing(null); };

  const patchCategory = (catId, patch) => setEditing((d) => ({ ...d, categories: d.categories.map((c) => c.id === catId ? { ...c, ...patch } : c) }));
  const patchItem = (catId, itemId, patch) => setEditing((d) => ({ ...d, categories: d.categories.map((c) => c.id !== catId ? c : { ...c, items: c.items.map((it) => it.id === itemId ? { ...it, ...patch } : it) }) }));
  const addCategory = () => setEditing((d) => ({ ...d, categories: [...d.categories, _awNewCategory()] }));
  const removeCategory = (catId) => setEditing((d) => ({ ...d, categories: d.categories.length > 1 ? d.categories.filter((c) => c.id !== catId) : d.categories }));
  const addItem = (catId) => setEditing((d) => ({ ...d, categories: d.categories.map((c) => c.id === catId ? { ...c, items: [...c.items, _awNewItem()] } : c) }));
  const removeItem = (catId, itemId) => setEditing((d) => ({ ...d, categories: d.categories.map((c) => c.id !== catId ? c : { ...c, items: c.items.length > 1 ? c.items.filter((it) => it.id !== itemId) : c.items }) }));

  const draftSubtotal = editing ? awSubtotal(editing.categories) : 0;
  const draftDiscount = editing ? Number(String(editing.discount).replace(/,/g, "")) || 0 : 0;
  const draftTotal = Math.max(0, draftSubtotal - draftDiscount);

  const save = async () => {
    if (!folderId) { alert("Open a project first."); return; }
    if (!editing.title || !editing.title.trim()) { alert("Please enter a title — it becomes the project name."); return; }
    const cleanCategories = editing.categories.map((c) => ({
      label: c.label || "",
      items: c.items.filter((it) => it.description || it.materialCost || it.laborCost).map((it) => ({
        description: it.description || "", qty: it.qty || "", unit: it.unit || "",
        materialCost: Number(String(it.materialCost).replace(/,/g, "")) || 0,
        laborCost: Number(String(it.laborCost).replace(/,/g, "")) || 0
      }))
    })).filter((c) => c.items.length);
    setSaving(true);
    let createdChildId = null;
    let createdBudget = false;
    try {
      const uid = window.currentDataUserId || (firebase.auth().currentUser && firebase.auth().currentUser.uid) || null;
      let childId = editing.childFolderId;
      if (childId) {
        await db.collection("folders").doc(childId).update({ name: editing.title });
        await db.collection("folderBudgets").doc(childId).set({ userId: uid, totalBudget: draftTotal });
      } else {
        const ref = await db.collection("folders").add({
          userId: uid, name: editing.title, description: "", parentFolderId: folderId,
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        childId = ref.id;
        createdChildId = childId;
        if (window.currentUserRole === "owner") {
          await db.collection("folderBudgets").doc(childId).set({ userId: uid, totalBudget: draftTotal });
          createdBudget = true;
          const policy = window.PC_ALLOCATION_DEFAULTS;
          await db.collection("projectControlAllocationPolicies").doc(childId).set({
            userId: uid, directPct: Number(policy.directPct), indirectPct: Number(policy.indirectPct),
            targetMarginPct: Number(policy.targetMarginPct), updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        }
      }
      const awPayload = {
        userId: uid, folderId: childId, title: editing.title, workDate: editing.workDate || "",
        categories: cleanCategories, discount: draftDiscount,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      if (editing.id) {
        await db.collection("additionalWorks").doc(editing.id).update(awPayload);
      } else {
        awPayload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
        await db.collection("additionalWorks").add(awPayload);
      }
      setEditing(null);
    } catch (err) {
      if (createdChildId) {
        if (createdBudget) await db.collection("folderBudgets").doc(createdChildId).delete().catch(() => {});
        await db.collection("folders").doc(createdChildId).delete().catch(() => {});
      }
      alert("Save failed: " + (err.message || err));
    }
    setSaving(false);
  };
  const deleteChild = async (child) => {
    // WorkMate requests (0085) keep their Additional Works job as history:
    // refuse before the confirm, never after a half-delete. A failed check
    // deletes nothing.
    try {
      const { data: reqCount, error: reqErr } = await window.sbClient.rpc("pr_folder_request_count", { p_folder: child.id });
      if (reqErr) throw reqErr;
      if (reqCount > 0) {
        alert(`"${child.name}" has ${reqCount} WorkMate request(s), so it cannot be deleted — the requests keep it as their history.`);
        return;
      }
    } catch (err) {
      alert("Could not check for WorkMate requests, so nothing was deleted: " + (err.message || err));
      return;
    }
    try {
      const { data: purCount, error: purErr } = await window.sbClient.rpc("pur_live_purchases", { p_folder: child.id, p_period: null });
      if (purErr) throw purErr;
      if (purCount > 0) {
        alert(`"${child.name}" has ${purCount} purchase(s), so it cannot be deleted. Void them in Expenses first.`);
        return;
      }
    } catch (err) {
      alert("Could not check for purchases, so nothing was deleted: " + (err.message || err));
      return;
    }
    if (!confirm(`Delete "${child.name}"? This removes its contract amount and any billing periods/entries recorded under it.`)) return;
    try { await db.collection("folders").doc(child.id).delete(); } catch (err) { alert("Delete failed: " + (err.message || err)); }
  };

  const card = (label, value, accent) => h("div", { className: "drill-stat" },
    h("div", { className: "lbl" }, label),
    h("div", { className: "val" + (accent ? " total" : "") }, value));
  const kpis = h("div", { className: "drill-stats" },
    card("Total Additional Works", _staff() ? children.length + " project" + (children.length === 1 ? "" : "s") : "₱ " + peso(grandTotal), true),
    card("Projects", children.length),
    _staff() ? null : card("Total Spent", "₱ " + peso(totalSpent)));

  const headerRow = h("tr", { style: { background: "#faf9f7", color: "var(--text-light)", textAlign: "left" } },
    ["Name", "Contract", "Spent", PF_LABELS.contractLessCost, ""].map((t, i) => h("th", { key: i, style: { padding: "10px 16px", font: "600 10.5px 'IBM Plex Sans'", letterSpacing: ".06em", textTransform: "uppercase" } }, t)));

  const bodyRows = children.length
    ? children.map((cf) => h("tr", { key: cf.id, style: { borderTop: "1px solid #f0efec", cursor: "pointer" }, onClick: () => onOpenChild(cf.id) },
        h("td", { style: { padding: "12px 16px", fontWeight: 600 } }, esc(cf.name) || "—"),
        h("td", { style: { padding: "12px 16px" } }, _staff() ? "—" : "₱ " + peso(cf.revenue)),
        h("td", { style: { padding: "12px 16px" } }, _staff() ? "—" : "₱ " + peso(_projSpent(cf))),
        h("td", { style: { padding: "12px 16px", fontWeight: 600 } }, _staff() ? "—" : _awAllTime ? pfPeso(pfCents(cf.revenue) - pfCents(_projSpent(cf))) : PF_LABELS.allTimeOnly),
        h("td", { style: { padding: "12px 16px", textAlign: "right", whiteSpace: "nowrap" } },
          h("button", { onClick: (ev) => { ev.stopPropagation(); onOpenChild(cf.id); }, title: "Open", style: { border: 0, background: "#eef6f1", color: "var(--brand-green)", borderRadius: 8, padding: "6px 9px", cursor: "pointer", marginRight: 6, font: "600 12px 'IBM Plex Sans'" } }, "Open →"),
          !_staff() && h("button", { onClick: (ev) => { ev.stopPropagation(); openEditChild(cf); }, title: "Edit BOQ breakdown", style: { border: 0, background: "#f0efec", color: "var(--text-primary)", borderRadius: 8, padding: "6px 9px", cursor: "pointer", marginRight: 6 } }, Ico.pencil),
          h("button", { onClick: (ev) => { ev.stopPropagation(); deleteChild(cf); }, title: "Delete", style: { border: 0, background: "#fdecea", color: "#c0564a", borderRadius: 8, padding: "6px 9px", cursor: "pointer" } }, Ico.trash))))
    : [h("tr", { key: "empty" }, h("td", { colSpan: 5, style: { padding: "28px 16px", textAlign: "center", color: "var(--text-light)" } }, "No Additional Works projects yet for this project."))];

  const recordsPanel = h("div", { style: { border: "1px solid #e7e6e2", borderRadius: 14, background: "#fff", overflow: "hidden" } },
    h("div", { style: { font: "600 14px 'IBM Plex Sans'", padding: "16px 20px" } }, "Additional Works Projects"),
    h("table", { style: { width: "100%", borderCollapse: "collapse", font: "400 13px 'IBM Plex Sans'" } },
      h("thead", null, headerRow), h("tbody", null, bodyRows)));

  const inStyle = { width: "100%", padding: "8px 10px", border: "1.5px solid #e5e7eb", borderRadius: 8, font: "400 13px 'IBM Plex Sans'", boxSizing: "border-box" };
  const field = (label, input, w) => h("div", { style: { marginBottom: 10, flex: w || "1 1 120px", minWidth: 0 } },
    h("label", { style: { font: "600 11px 'IBM Plex Sans'", display: "block", marginBottom: 4, color: "var(--text-light)" } }, label), input);

  const createModal = creating ? h("div", { style: { position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }, onClick: (ev) => { if (ev.target === ev.currentTarget) closeCreate(); } },
    h("div", { style: { background: "#fff", borderRadius: 16, width: "100%", maxWidth: 420, padding: 24 } },
      h("h3", { style: { font: "700 16px 'IBM Plex Sans'", margin: "0 0 16px" } }, "New Additional Works"),
      field("Project Name", h("input", { type: "text", autoFocus: true, value: creating.title, onChange: (ev) => setCreating({ ...creating, title: ev.target.value }), placeholder: "e.g. Additional Works Rev. 1", style: inStyle })),
      field("Date", h("input", { type: "date", value: creating.workDate, onChange: (ev) => setCreating({ ...creating, workDate: ev.target.value }), style: inStyle })),
      h("div", { style: { fontSize: 12, color: "var(--text-light)", margin: "-4px 0 16px" } }, "You can price it (categories, line items, discount) afterward via the edit icon."),
      h("div", { style: { display: "flex", justifyContent: "flex-end", gap: 10 } },
        h("button", { onClick: closeCreate, disabled: savingNew, style: { padding: "9px 16px", borderRadius: 9, border: "1px solid #e5e7eb", background: "#fff", cursor: "pointer", font: "600 13px 'IBM Plex Sans'" } }, "Cancel"),
        h("button", { onClick: saveNew, disabled: savingNew, style: { padding: "9px 18px", borderRadius: 9, border: 0, background: "var(--brand-green)", color: "#fff", cursor: "pointer", font: "700 13px 'IBM Plex Sans'" } }, savingNew ? "Saving…" : "Create Project")))) : null;

  const itemRow = (cat, it) => h("div", { key: it.id, style: { display: "flex", gap: 8, alignItems: "flex-end", marginBottom: 8, flexWrap: "wrap" } },
    field("Description", h("input", { type: "text", value: it.description, onChange: (ev) => patchItem(cat.id, it.id, { description: ev.target.value }), placeholder: "e.g. Shower Set", style: inStyle }), "1 1 200px"),
    field("Qty", h("input", { type: "text", value: it.qty, onChange: (ev) => patchItem(cat.id, it.id, { qty: ev.target.value }), placeholder: "1.00", style: inStyle }), "0 1 70px"),
    field("Unit", h("input", { type: "text", value: it.unit, onChange: (ev) => patchItem(cat.id, it.id, { unit: ev.target.value }), placeholder: "lot", style: inStyle }), "0 1 70px"),
    field("Material (₱)", h("input", { type: "text", value: it.materialCost, onChange: (ev) => patchItem(cat.id, it.id, { materialCost: ev.target.value }), placeholder: "0.00", style: inStyle }), "0 1 110px"),
    field("Labor (₱)", h("input", { type: "text", value: it.laborCost, onChange: (ev) => patchItem(cat.id, it.id, { laborCost: ev.target.value }), placeholder: "0.00", style: inStyle }), "0 1 110px"),
    h("div", { style: { flex: "0 1 90px", font: "600 13px 'IBM Plex Sans'", padding: "8px 0", textAlign: "right" } }, "₱ " + peso(awLineTotal(it))),
    h("button", { onClick: () => removeItem(cat.id, it.id), title: "Remove item", style: { border: 0, background: "#fdecea", color: "#c0564a", borderRadius: 8, padding: "8px 9px", cursor: "pointer", flex: "none" } }, Ico.trash));

  const categoryBlock = (cat, idx) => h("div", { key: cat.id, style: { border: "1px solid #e7e6e2", borderRadius: 12, padding: 14, marginBottom: 12 } },
    h("div", { style: { display: "flex", gap: 8, alignItems: "center", marginBottom: 10 } },
      h("input", { type: "text", value: cat.label, onChange: (ev) => patchCategory(cat.id, { label: ev.target.value }), placeholder: `e.g. ${String.fromCharCode(65 + idx)}. Plumbing Fixtures`, style: { ...inStyle, fontWeight: 600, flex: 1 } }),
      h("button", { onClick: () => removeCategory(cat.id), title: "Remove category", style: { border: 0, background: "#fdecea", color: "#c0564a", borderRadius: 8, padding: "8px 9px", cursor: "pointer", flex: "none" } }, Ico.trash)),
    cat.items.map((it) => itemRow(cat, it)),
    h("button", { onClick: () => addItem(cat.id), style: { border: "1.5px dashed #d1d5db", background: "#fff", color: "var(--text-light)", borderRadius: 8, padding: "7px 12px", cursor: "pointer", font: "600 12px 'IBM Plex Sans'" } }, "+ Add Line Item"));

  const modal = editing && !_staff() ? h("div", { style: { position: "fixed", inset: 0, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999, padding: 16 }, onClick: (ev) => { if (ev.target === ev.currentTarget) closeModal(); } },
    h("div", { style: { background: "#fff", borderRadius: 16, width: "100%", maxWidth: 720, maxHeight: "88vh", overflowY: "auto", padding: 24 } },
      h("h3", { style: { font: "700 16px 'IBM Plex Sans'", margin: "0 0 16px" } }, editing.childFolderId ? "Edit Additional Works" : "New Additional Works"),
      h("div", { style: { display: "flex", gap: 12, flexWrap: "wrap" } },
        field("Title", h("input", { type: "text", value: editing.title, onChange: (ev) => setEditing({ ...editing, title: ev.target.value }), placeholder: "e.g. Additional Works Rev. 1", style: inStyle }), "2 1 260px"),
        field("Date", h("input", { type: "date", value: editing.workDate, onChange: (ev) => setEditing({ ...editing, workDate: ev.target.value }), style: inStyle }), "1 1 160px")),
      h("div", { style: { margin: "14px 0 8px", font: "600 12.5px 'IBM Plex Sans'" } }, "Line Items by Category"),
      editing.categories.map((cat, idx) => categoryBlock(cat, idx)),
      h("button", { onClick: addCategory, style: { border: "1.5px dashed #d1d5db", background: "#fff", color: "var(--text-light)", borderRadius: 8, padding: "8px 14px", cursor: "pointer", font: "600 12.5px 'IBM Plex Sans'", marginBottom: 16 } }, "+ Add Category"),
      h("div", { style: { borderTop: "1px solid #f0efec", paddingTop: 14, display: "flex", justifyContent: "flex-end" } },
        h("div", { style: { width: 260 } },
          h("div", { style: { display: "flex", justifyContent: "space-between", marginBottom: 6, font: "400 13px 'IBM Plex Sans'" } }, h("span", null, "Subtotal"), h("span", null, "₱ " + peso(draftSubtotal))),
          h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 } },
            h("span", { style: { font: "400 13px 'IBM Plex Sans'" } }, "Discount"),
            h("input", { type: "text", value: editing.discount, onChange: (ev) => setEditing({ ...editing, discount: ev.target.value }), placeholder: "0.00", style: { ...inStyle, width: 120, textAlign: "right" } })),
          h("div", { style: { display: "flex", justifyContent: "space-between", font: "700 15px 'IBM Plex Sans'", borderTop: "1px solid #f0efec", paddingTop: 8 } }, h("span", null, "Total"), h("span", null, "₱ " + peso(draftTotal))))),
      h("div", { style: { display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 } },
        h("button", { onClick: closeModal, disabled: saving, style: { padding: "9px 16px", borderRadius: 9, border: "1px solid #e5e7eb", background: "#fff", cursor: "pointer", font: "600 13px 'IBM Plex Sans'" } }, "Cancel"),
        h("button", { onClick: save, disabled: saving, style: { padding: "9px 18px", borderRadius: 9, border: 0, background: "var(--brand-green)", color: "#fff", cursor: "pointer", font: "700 13px 'IBM Plex Sans'" } }, saving ? "Saving…" : "Save Additional Works")))) : null;

  const head = h("div", { className: "drill-head", style: { marginTop: 14 } },
    h("div", { style: { minWidth: 0 } },
      h("div", { className: "eyebrow", style: { marginBottom: 10 } }, "Additional Works \xB7 Contract Extensions"),
      h("h2", null, "Additional Works"),
      h("div", { className: "sub" }, esc(project && project.name), project && project.code ? " \xB7 " + project.code : "")),
    h("button", { onClick: openAdd, style: { display: "inline-flex", alignItems: "center", gap: 8, background: "var(--brand-green)", color: "#fff", border: 0, borderRadius: 10, padding: "11px 20px", font: "700 13px 'IBM Plex Sans'", cursor: "pointer", whiteSpace: "nowrap", flex: "none" } }, "+ New Additional Works"));

  return h("section", { className: "drill" },
    h("button", { className: "back-btn", onClick: onBack, title: "Go back to Project Control" }, Ico.arrowL, " Back to Project Control"),
    head, kpis, recordsPanel, modal, createModal);
}
function _esc2(s) { return String(s == null ? "" : s); }
// Lucide 1.96 (lucide.dev, ISC licence): each icon's shapes joined into one path.
const LBR_ICONS = {
  photo: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM7 9a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21",
  receipt: "M13 16H8M14 8H8M16 12H8M4 3a1 1 0 0 1 1-1 1.3 1.3 0 0 1 .7.2l.933.6a1.3 1.3 0 0 0 1.4 0l.934-.6a1.3 1.3 0 0 1 1.4 0l.933.6a1.3 1.3 0 0 0 1.4 0l.933-.6a1.3 1.3 0 0 1 1.4 0l.934.6a1.3 1.3 0 0 0 1.4 0l.933-.6A1.3 1.3 0 0 1 19 2a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1 1.3 1.3 0 0 1-.7-.2l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.934.6a1.3 1.3 0 0 1-1.4 0l-.933-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-1.4 0l-.934-.6a1.3 1.3 0 0 0-1.4 0l-.933.6a1.3 1.3 0 0 1-.7.2 1 1 0 0 1-1-1z",
  pencil: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4",
  trash: "M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  dots: "M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M11 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M11 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0",
  printer: "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6M7 14h10a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-10a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1z",
  agreement: "M14.364 13.634a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506l4.013-4.009a1 1 0 0 0-3.004-3.004zM14.487 7.858A1 1 0 0 1 14 7V2M20 19.645V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l2.516 2.516M8 18h1",
  raise: "M12 18H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5M18 12h.01M19 22v-6M22 19l-3-3-3 3M6 12h.01M10 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0",
  edit: "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z",
  addFile: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M9 15h6M12 18v-6",
  files: "M6 14l1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
  phone: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-16a2 2 0 0 1 2 -2zM12 18h.01",
  history: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2",
  stop: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M10 9h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1z",
  reopen: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5",
  combine: "M14 3a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1M19 3a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1M7 15l3 3M7 21l3-3H5a2 2 0 0 1-2-2v-2M15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1zM4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1 -1 1h-5a1 1 0 0 1 -1 -1v-5a1 1 0 0 1 1 -1z"
};
// Project Control › Labor. One list in plain words, a worker opens in place.
// Spec: docs/superpowers/specs/2026-12-24-labor-screen-redesign-design.md
function LaborDrill({ project, onBack, laborTx, childMonths, contracts, folderPayroll, activeFolder, folderId, pmPaidByContractId }) {
  const rc = React.createElement;
  const [tab, setTab] = React.useState("all");               // which payments are listed: all | direct | liability
  const [searchQuery, setSearchQuery] = React.useState("");
  const [soaOpen, setSoaOpen] = React.useState(false);       // "Print a statement": the list of names
  const [openW, setOpenW] = React.useState({});
  // Which job is open inside each worker — one at a time. An absent key means
  // "untouched", so the first job starts open; "" means all shut.
  const [openJob, setOpenJob] = React.useState({});
  // Workers ⇄ Out Source (migration 0057). `labor_contracts` holds both kinds.
  // Out Source contracts are VENDOR subcontracts drawn down by the same payroll
  // rows, so their pesos stay in the Labor bucket and the money model is
  // untouched. The split is DERIVED from each payment's contract, never stamped
  // on the payroll row.
  const [lcSeg, setLcSeg] = React.useState("labor");
  // Linked Labor (migration 0113): a LINKED contract's card is its ACCOUNT, so
  // two linked people who share a typed name never share a card or a statement.
  // Unlinked contracts use the trimmed name. Linked accounts' names and worker
  // numbers load once (js/linked-labor.js); no peso is involved.
  const _LL = window.LinkedLabor || null;
  const _cardKey = (c) => (_LL ? _LL.cardKey(c) : (((c && c.workerName) || "—").trim() || "—"));
  const [, _setLlTick] = React.useState(0);
  React.useEffect(() => {
    if (!_LL) return;
    const ids = (contracts || []).filter((c) => c && c.workerId).map((c) => c.workerId);
    if (ids.length) _LL.people(ids).then(() => _setLlTick((n) => n + 1));
    _LL.me().then(() => _setLlTick((n) => n + 1));
  }, [contracts]);
  const [openPay, setOpenPay] = React.useState("");          // phone: the payment whose buttons are open
  const [showAll, setShowAll] = React.useState({});
  const [moreOpen, setMoreOpen] = React.useState(false);     // Print and settings

  const _isOutsourceC = (c) => (typeof window.lcIsOutsource === "function" ? window.lcIsOutsource(c) : !!c && c.category === "outsource");
  const _isDailyC = (c) => (typeof window.lcIsDaily === "function" ? window.lcIsDaily(c) : !!c && c.payBasis === "daily");
  // Lumpsum works (migration 0062): ONE capped contract listing several works,
  // paid by a single payment stream. No amount per work, deliberately: it would
  // invent a balance nobody agreed to.
  const _lcWorks = (c) => (typeof window.lcWorksList === "function"
    ? window.lcWorksList(c)
    : (Array.isArray(c && c.works) ? c.works.map((w) => String(w || "").trim()).filter(Boolean) : []));

  // ---- words and pesos ----
  const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;
  // Whole pesos stay short; centavos show only when there are any, so a balance
  // of ₱0.50 never reads as "₱0 left".
  const money = (n) => {
    const v = cents(n), d = v % 1 ? 2 : 0;
    return "₱" + v.toLocaleString("en-PH", { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const sameWords = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const many = (n, one, more) => n + " " + (n === 1 ? one : more);
  const nPays = (n) => many(n, "payment", "payments");
  const vendors = lcSeg === "outsource";
  const nPeople = (n) => vendors ? many(n, "company", "companies") : many(n, "worker", "workers");
  const listed = (a) => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0];
  const sum = (list, k) => cents(list.reduce((s, x) => s + (Number(x[k]) || 0), 0));
  const when = (p) => String(p.dateTime || p.date || "");
  const oldestFirst = (list) => [...list].sort((a, b) => when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0);
  const dayLabel = (p) => {
    const s = when(p);
    if (!s) return "No date";
    const d = new Date(s.includes("T") && s.length > 10 ? s : s.slice(0, 10) + "T00:00:00");
    return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  };
  const forWhat = (p) => {
    if (p.type === "liability") return "Government contribution";
    const m = String(p.payMilestone || "");
    return m === "advance" ? "Advance (vale)" : m ? m.charAt(0).toUpperCase() + m.slice(1) : "Payment";
  };

  // ---- contract math ----
  // "paid" combines this folder's own payroll entries with any payments logged
  // against the same contract id through a linked Project Management project's
  // Daily Expenses (weeklyBills) — otherwise a contract paid off in PM still
  // reads as unpaid here, since the two systems keep separate payment ledgers.
  // DAILY (migration 0063) is UNCAPPED: it has no price to be left of, over, or
  // fully paid against, so it never enters the balance — its payments would be
  // subtracted from a ceiling they were never drawn against.
  const _osIds = new Set((contracts || []).filter(_isOutsourceC).map((c) => c.id));
  const _inSeg = (p) => !!(p.contractId && _osIds.has(p.contractId)) === vendors;
  const _allPays = (folderPayroll || []).filter(_inSeg);     // every date
  const _lcRows = (contracts || []).filter((c) => _isOutsourceC(c) === vendors).map((c) => {
    const all = _allPays.filter((p) => p.contractId === c.id);
    const daily = _isDailyC(c);
    const agreed = daily ? 0 : (Number(c.agreedAmount) || 0);
    const pmPaid = (pmPaidByContractId && pmPaidByContractId[c.id]) || 0;
    const paid = cents(sum(all, "amount") + pmPaid);
    const capped = agreed > 0;
    const balance = capped ? cents(agreed - paid) : 0;
    return { c, all, agreed, pmPaid, paid, daily, capped, left: Math.max(0, balance), over: Math.max(0, -balance) };
  });

  // ---- one card per person ----
  // A payment LINKED to a contract groups under that CONTRACT's worker, so a
  // mismatched typed name ("Mark Frias" on the payment, "Mark Frias (Demolition)"
  // on the contract) doesn't split it into a second card. `all` is every
  // payment; `pays` is the ones the date and payment filters let through.
  const _people = {};
  const _person = (key) => _people[key] || (_people[key] = { key, jobs: [], all: [], pays: [] });
  const _keyByContract = {};
  _lcRows.forEach((r) => { const k = _cardKey(r.c); _keyByContract[r.c.id] = k; _person(k).jobs.push(r); });
  const _keyOfPay = (p) => (p.contractId && _keyByContract[p.contractId]) || (p.name || "—").trim() || "—";
  _allPays.forEach((p) => _person(_keyOfPay(p)).all.push(p));
  (laborTx || []).filter((p) => _inSeg(p) && (tab === "all" || p.type === tab)).forEach((p) => _person(_keyOfPay(p)).pays.push(p));
  const people = Object.values(_people).map((p) => {
    const own = new Set(p.jobs.map((r) => r.c.id));
    const capped = p.jobs.filter((r) => r.capped);
    // Not on one of this person's contracts: untagged pay, and pay whose
    // contract was deleted — both stay visible under "Other payments".
    const isOther = (x) => !own.has(x.contractId);
    const left = sum(capped, "left"), over = sum(capped, "over");
    const loose = cents(sum(p.jobs.filter((r) => !r.capped), "paid") + sum(p.all.filter(isOther), "amount"));
    return { ...p, isOther, capped, agreed: sum(capped, "agreed"), paidCap: sum(capped, "paid"), left, over, loose,
      kind: left > 0 ? "left" : over > 0 ? "over" : capped.length ? "done" : "loose",
      // A linked account is called by its recorded name and worker number ("Juan Cruz · W-0013").
      label: (_LL && _LL.isAccountKey(p.key) && p.jobs[0]) ? _LL.labelOf(p.jobs[0].c) : p.key,
      role: (p.jobs[0] && p.jobs[0].c.role) || (p.all[0] && p.all[0].role) || (p.jobs[0] && p.jobs[0].c.trade) || "" };
  }).sort((a, b) => a.label.localeCompare(b.label));

  // ---- totals: every date, whatever is searched or filtered ----
  // Still to pay adds only what is left. Money paid OVER a price is its own line:
  // taking one from the other would hide what is still owed.
  const totAgreed = sum(people, "agreed"), totLeft = sum(people, "left"), totOver = sum(people, "over"), totLoose = sum(people, "loose");
  const totInside = cents(sum(people, "paidCap") - totOver);
  const nJobs = _lcRows.filter((r) => r.capped).length;
  const nOwed = people.filter((p) => p.left > 0).length;

  // ---- what is on screen ----
  const govOnly = tab === "liability";
  const q = searchQuery.trim().toLowerCase();
  const shown = people.filter((p) => (p.pays.length || (p.jobs.length && !govOnly))
    && (!q || [p.label, p.role].concat(p.jobs.map((r) => r.c.scope), p.pays.map((x) => x.name + " " + x.role)).join(" ").toLowerCase().includes(q)));

  const exportCsv = () => {
    if (_staff()) return;
    const headers = ["Date", "Worker", "Role", "Category", "Hours", "Amount (PHP)"];
    const csvEsc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const onScreen = new Set(shown.flatMap((p) => p.pays));
    const rows = laborTx.filter((x) => onScreen.has(x)).map((row) => [
      row.date || "",
      row.name || "",
      row.role || "",
      row.type || "",
      row.hours || "",
      Number(row.amount) || 0
    ].map(csvEsc).join(","));
    const csv = [headers.map(csvEsc).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `labor-${project.code || "export"}-${_ovhdLocalToday()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  };

  const icon = (d, size, weight) => rc("svg", { width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    strokeWidth: weight || 2.4, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, rc("path", { d }));
  const RIGHT = "m9 6 6 6-6 6", DOWN = "m6 9 6 6 6-6";
  // A button that says what it does on a second line.
  const tile = (title, sub, onClick, cls) => rc("button", { key: title, type: "button", className: "lbr-tile" + (cls ? " " + cls : ""), onClick },
    rc("span", { className: "lbr-tile-t" }, title), rc("span", { className: "lbr-tile-s" }, sub));
  // A job button: an icon and a short word. What it does shows on hover, and is
  // read out by a screen reader.
  const tool = (o) => rc("button", { key: o.title, type: "button", className: "lbr-tool" + (o.cls ? " " + o.cls : ""),
      "aria-label": o.title, "aria-description": o.sub, onClick: o.go },
    icon(LBR_ICONS[o.ic], 16, 2), rc("span", { className: "lbr-word" }, o.word),
    rc("span", { className: "lbr-tip", "aria-hidden": "true" }, rc("strong", null, o.title), " ", o.sub));
  const tools = (sets) => {
    const some = sets.filter((x) => x && x.length);
    return some.length ? rc("div", { className: "lbr-tools" }, some.map((x) => rc("div", { key: x[0].title, className: "lbr-tgroup" }, x.map(tool)))) : null;
  };

  // ---- one payment ----
  // Staff see the pesos they enter, so NOTHING on this screen may measure those
  // pesos against an agreed price: no price, balance, bar, group or "fully paid".
  // Any of them, beside the pesos paid, states the total (owner decision 2026-11-09).
  // Its buttons are icons under one row of words (payHeads). On a phone there is no
  // such row: the dots open the payment's own buttons, each with its word.
  const payHeads = (rows) => _staff() ? ["Edit", "Delete"] : (rows.some((p) => p.hasPhoto) ? ["Photo"] : []).concat("Receipt", "Edit", "Delete");
  const payRow = (p, left, heads) => {
    const which = dayLabel(p) + ", " + money(p.amount), open = openPay === p.id;
    const act = (label, ic, onClick, cls) => rc("button", { key: label, type: "button", className: "lbr-act" + (cls || ""), style: { gridColumn: heads.indexOf(label) + 1 },
      "aria-label": label + " payment, " + which, onClick }, icon(LBR_ICONS[ic], 16, 2), rc("span", { className: "lbr-word" }, label));
    return rc("li", { key: p.id, className: "lbr-pay lbr-grid" + (open ? " open" : "") },
      rc("span", { className: "lbr-date" }, dayLabel(p)),
      rc("span", { className: "lbr-for" }, forWhat(p),
        p.pettyCashBy ? rc("span", { className: "lc2-mile lc2-petty", title: "Paid from a staff buyer's petty cash" }, _pcTag(p.pettyCashBy)) : null),
      rc("span", { className: "lbr-paid" }, money(p.amount)),
      rc("span", { className: "lbr-left" + (left < 0 ? " neg" : "") },
        left === undefined ? "" : left < 0 ? money(-left) + " over" : money(left),
        left >= 0 ? rc("span", { className: "lbr-ph" }, " left") : null),
      rc("button", { type: "button", className: "lbr-dots", "aria-label": "Options for the payment of " + which, "aria-expanded": open,
        onClick: () => setOpenPay(open ? "" : p.id) }, icon(LBR_ICONS.dots, 18, 2)),
      rc("span", { className: "lbr-acts" },
        !_staff() && p.hasPhoto && act("Photo", "photo", _pcMoneyAction(() => window.lcLedgerViewReceipt && window.lcLedgerViewReceipt(p.id))),
        !_staff() && act("Receipt", "receipt", _pcMoneyAction(() => window.printSinglePayrollInvoice && window.printSinglePayrollInvoice(p.id))),
        act("Edit", "pencil", () => window.openEditPayrollModal && window.openEditPayrollModal(p.id)),
        act("Delete", "trash", () => window.deletePayroll && window.deletePayroll(p.id), " quiet")));
  };
  // What was left of the agreed price after each payment, over EVERY date, so a
  // filtered list still reads right. Payments made in Project Management have no
  // row and no date here, so they come off the price first.
  const leftAfter = (r) => {
    let run = cents(r.agreed - r.pmPaid);
    const at = {};
    oldestFirst(r.all).forEach((p) => { run = cents(run - (Number(p.amount) || 0)); at[p.id] = run; });
    return at;
  };
  // A long list shows its newest five until asked.
  const isCut = (id, list) => list.length > 6 && !showAll[id];
  const payList = (id, list, r) => {
    const at = r && r.capped && !_staff() ? leftAfter(r) : null;
    const all = oldestFirst(list).reverse(), rows = isCut(id, list) ? all.slice(0, 5) : all, heads = payHeads(rows);
    return rc("div", { style: { "--acts": heads.length } },
      rc("div", { className: "lbr-phead lbr-grid", "aria-hidden": "true" }, rc("span", null, "Date paid"), rc("span", null, "For"),
        rc("span", { className: "r" }, "Paid"), rc("span", { className: "r" }, at ? "Left after" : ""), rc("span", { className: "lbr-heads" }, heads.map((x) => rc("span", { key: x }, x)))),
      rc("ul", { className: "lbr-pays" }, rows.map((p) => payRow(p, at ? at[p.id] : undefined, heads))));
  };

  // ---- one job ----
  // Linked Labor (0113), owner accounts: who sees this job on the phone.
  const accountLine = (r) => (!_staff() && _LL && !_isOutsourceC(r.c))
    ? (r.c.workerId
        ? (_LL.personOf(r.c.workerId) ? _LL.personOf(r.c.workerId).name + " · " + _LL.workerNo(_LL.personOf(r.c.workerId).no) : "The connected worker") + " sees this job on their phone."
        : "Not connected yet. Connect it so the worker sees this job on their phone.")
    : "";
  const jobOptions = (r) => _staff() ? [] : [
    !r.daily && { title: "Raise the agreed price", word: "Raise price", ic: "raise", sub: "Extra work was added to this job.", go: () => window.lcOpenRaiseCap && window.lcOpenRaiseCap(r.c.id) },
    { title: "Edit the contract", word: "Edit", ic: "edit", sub: "Fix the job name, worker or price.", go: () => window.lcOpenEdit && window.lcOpenEdit(r.c.id) },
    // e.currentTarget (not e.target): lcAddFile anchors its picker to the button itself.
    { title: "Add a file", word: "Add file", ic: "addFile", sub: "The signed agreement or a photo of it.", go: (e) => window.lcAddFile && window.lcAddFile(r.c.id, e.currentTarget) },
    { title: "See files", word: "Files", ic: "files", sub: "Open what was added before.", go: () => window.lcViewFiles && window.lcViewFiles(r.c.id) },
    // Main owner only (0113). End / Reopen and the history are for owner accounts.
    _LL && _LL.isMainOwnerNow() && !_isOutsourceC(r.c) && { title: "WorkMate account", word: "WorkMate", ic: "phone", sub: accountLine(r), go: () => _LL.openLinkDialog(r.c, project && project.name) },
    _LL && { title: "See changes", word: "Changes", ic: "history", sub: "Who changed this contract, and when.", go: () => _LL.openHistory(r.c) },
    _LL && (r.c.endedAt
      ? { title: "Reopen this job", word: "Reopen job", ic: "reopen", last: true, sub: "The work is going on again.", go: () => _LL.confirmReopen(r.c) }
      : { title: "End this job", word: "End job", ic: "stop", last: true, sub: "No more work. It can still be paid.", go: () => _LL.confirmEnd(r.c) }),
    { title: "Delete the contract", word: "Delete", ic: "trash", last: true, sub: "Only if it was added by mistake.", cls: "neg", go: () => window.lcDelete && window.lcDelete(r.c.id) }
  ].filter(Boolean);
  const endedTag = rc("span", { className: "lbr-tag", title: "No more work on this job. It keeps its payments and can still be paid." }, "Ended");
  const balanceOf = (x) => x.over > 0 && !(x.left > 0) ? money(x.over) + " over" : x.left > 0 ? money(x.left) + " left" : "Fully paid";
  const inkOf = (x) => x.left > 0 ? " due" : x.over > 0 ? " neg" : "";

  // `alone`: the worker's only block, so it needs no heading of its own and the
  // worker's prints sit beside its options.
  const jobBlock = (p, b, alone, prints) => {
    const r = b.r, open = alone || b.open;
    const balance = r && r.capped && !_staff();
    const nAll = b.all.length, nShown = b.pays.length;
    const count = nShown < nAll ? "Showing " + nShown + " of " + nPays(nAll) : nPays(nAll);
    const works = r ? _lcWorks(r.c) : [];
    const facts = !r ? (govOnly ? count : count + ", not part of a contract job")
      : count + (r.daily ? ", paid by the day" + (_staff() ? "" : " with no agreed price")
          : vendors ? ", one contract" : r.c.payType === "inhouse" ? ", in-house contract" : ", pakyaw contract")
        + (works.length ? ". One price for " + listed(works) : "")
        + (r.pmPaid > 0 ? ". " + money(r.pmPaid) + " more was paid in Project Management" : "")
        // The main owner reads this on the WorkMate button; another owner has no such button.
        + (_LL && !_LL.isMainOwnerNow() && r.c.workerId && accountLine(r) ? ". " + accountLine(r) : "");
    const options = r ? jobOptions(r) : [];
    const more = isCut(b.id, b.pays) ? rc("button", { type: "button", className: "lbr-link", onClick: () => setShowAll((s) => ({ ...s, [b.id]: true })) },
      icon(DOWN), "Show all " + nShown + " payments") : null;
    const bar = tools([prints, options.filter((o) => !o.last), options.filter((o) => o.last)]);
    return rc("div", { key: b.id, className: "lbr-job" + (alone ? " alone" : "") },
      alone ? null : rc("button", { type: "button", className: "lbr-jhead", "aria-expanded": open,
          onClick: () => setOpenJob((s) => ({ ...s, [p.key]: open ? "" : b.id })) },
        rc("span", { className: "lbr-turn" + (open ? " on" : "") }, icon(RIGHT)),
        rc("span", { className: "lbr-jtitle" }, b.title, r && r.c.endedAt ? endedTag : null),
        rc("span", { className: "lbr-jmid" }, balance ? money(r.paid) + " paid of " + money(r.agreed) : nPays(nAll)),
        rc("span", { className: "lbr-jright" + (balance ? inkOf(r) : "") }, balance ? balanceOf(r) : money(b.paid) + " paid")),
      open ? rc("div", { className: "lbr-jbody" },
        balance && r.over > 0 ? rc("div", { className: "lbr-over" },
          rc("p", null, rc("strong", null, money(r.over) + " more than the agreed price was paid."), " If extra work was added, raise the agreed price to match."),
          rc("button", { type: "button", onClick: () => window.lcOpenRaiseCap && window.lcOpenRaiseCap(r.c.id) }, "Raise the agreed price")) : null,
        rc("p", { className: "lbr-facts" }, facts),
        nShown ? payList(b.id, b.pays, r) : null,
        more || bar ? rc("div", { className: "lbr-foot" }, more, bar) : null
      ) : null);
  };

  // ---- one worker ----
  const card = (p) => {
    const jobs = govOnly ? [] : p.jobs;
    const other = govOnly ? p.pays : p.pays.filter(p.isOther);
    const blocks = jobs.map((r) => ({ id: r.c.id, title: r.c.scope || "Job with no name", r, all: r.all, pays: p.pays.filter((x) => x.contractId === r.c.id), paid: r.paid }));
    if (other.length) {
      const all = p.all.filter(govOnly ? (x) => x.type === "liability" : p.isOther);
      blocks.push({ id: p.key + "|other", title: "Other payments", all, pays: other, paid: sum(all, "amount") });
    }
    const openId = Object.prototype.hasOwnProperty.call(openJob, p.key) ? openJob[p.key] : blocks[0].id;
    blocks.forEach((b) => { b.open = b.id === openId; });
    const alone = blocks.length === 1;
    const open = !!openW[p.key];
    const kind = _staff() || govOnly ? "loose" : p.kind;
    const count = nPays(blocks.reduce((s, b) => s + b.all.length, 0));
    const full = Math.max(p.agreed, p.paidCap);
    const work = govOnly ? "" : p.jobs.length === 1 ? (p.jobs[0].c.scope || "1 job") : p.jobs.length ? p.jobs.length + " jobs" : p.role ? "no contract job" : "No contract job";
    const pct = (n) => (full > 0 ? n / full * 100 : 0).toFixed(1) + "%";
    // Who Pay is for. The typed name, not the card's label or key: a linked
    // account's card is keyed by the account and labelled with a worker number.
    const payName = p.jobs.length ? p.jobs[0].c.workerName : p.key;
    const payFor = { name: payName && payName !== "—" ? payName : "", jobs: p.jobs.map((r) => r.c.id) };
    // Which jobs ONE agreement covers, asked of the module that builds the sheet
    // (lcWorkerContracts) rather than guessed from this card — nameless contracts
    // share a "—" card but never share an agreement. A vendor's sheet is the Out
    // Source agreement, a worker's the employee manual; both state the agreed
    // amount in pesos, so staff never get either.
    const agrJobs = (!_staff() && jobs.length && window.lcWorkerContracts) ? window.lcWorkerContracts(p.jobs[0].c) : [];
    const prints = _staff() || !jobs.length ? null : [
      { title: "Print statement", word: "Statement", ic: "printer", sub: "Every payment made to this " + (vendors ? "company" : "worker") + ".", go: () => window.printWorkerLaborSOA && window.printWorkerLaborSOA(p.key, project.id, lcSeg) },
      agrJobs.length > 0 && { title: "Print agreement", word: "Agreement", ic: "agreement", sub: "The contract, ready to sign.", go: () => window.lcOpenAgreement && window.lcOpenAgreement(agrJobs[0].id) },
      // Several jobs into ONE lumpsum contract (migration 0062). The first job's
      // id, not the name: lcOpenMerge takes the same person's contracts only.
      jobs.length > 1 && { title: "Combine " + jobs.length + " jobs into one", word: "Combine jobs", ic: "combine", sub: "One contract with one price for all of them.", go: () => window.lcOpenMerge && window.lcOpenMerge(p.jobs[0].c.id) }
    ].filter(Boolean);
    return rc("li", { key: p.key, className: "lbr-card" + (open ? " open" : "") },
      rc("div", { className: "lbr-who" },
        rc("button", { type: "button", className: "lbr-open", "aria-expanded": open, onClick: () => setOpenW((s) => ({ ...s, [p.key]: !s[p.key] })) },
          rc("span", { className: "lbr-dot" }, rc("span", { className: "lbr-turn" + (open ? " on" : "") }, icon(RIGHT))),
          rc("span", { className: "lbr-id" },
            rc("span", { className: "lbr-name" }, p.label),
            rc("span", { className: "lbr-sub" }, (sameWords(p.role, work) ? [p.role] : [p.role, work]).filter(Boolean).join(", "),
              jobs.length && jobs.every((r) => r.c.endedAt) ? endedTag : null)),
          rc("span", { className: "lbr-mid" },
            kind === "left" || kind === "over" ? rc("span", { className: "lbr-bar", "aria-hidden": "true" },
              rc("i", { style: { width: pct(p.paidCap - p.over) } }), rc("i", { className: "neg", style: { width: pct(p.over) } })) : null,
            kind === "loose" ? count
              : kind === "done" ? "Agreed price " + money(p.agreed)
              : money(p.paidCap) + " paid of " + money(p.agreed) + (kind === "left" && p.over > 0 ? ", one job is " + money(p.over) + " over" : "")),
          rc("span", { className: "lbr-right" + (kind === "loose" ? "" : inkOf(p)) },
            kind === "loose" ? money(govOnly ? blocks[0].paid : p.paidCap + p.loose) + " paid" : balanceOf(p))),
        rc("button", { type: "button", className: "lbr-paybtn" + (_staff() || kind === "left" ? " go" : ""), "aria-label": "Pay " + p.label,
          onClick: () => openAddEntry("labor", childMonths, activeFolder, payFor) }, "Pay")),
      open ? rc("div", { className: "lbr-body" },
        blocks.map((b) => jobBlock(p, b, alone, alone ? prints : null)),
        !alone && prints ? rc("div", { className: "lbr-foot" }, tools([prints])) : null) : null);
  };

  const groups = (_staff() ? [["", ""]] : govOnly ? [["", "Government contributions"]]
    : [["left", "Still to pay"], ["over", "Paid more than the agreed price"], ["loose", "No agreed price"], ["done", "Fully paid"]])
    .map(([kind, title]) => ({ kind, title, list: shown.filter((p) => !kind || p.kind === kind) })).filter((g) => g.list.length);

  // Staff see labor in pesos, so never the agreed prices nor the share of the
  // contract (it would reveal the contract value).
  const lead = [project.name,
    _staff() ? (vendors ? "Every payment made to the outside companies here" : "Every payment made to the workers here") : "",
    !_staff() && nJobs ? "The agreed price for " + many(nJobs, "job", "jobs") + " is " + money(totAgreed) : "",
    !_staff() && project.revenue > 0 ? "Labor is " + (project.labor / project.revenue * 100).toFixed(1) + "% of the contract price" : ""
  ].filter(Boolean).join(". ");
  const figure = (label, value, cls) => rc("div", { key: label, className: cls || "" }, rc("dt", null, label), rc("dd", null, money(value)));

  return rc("section", { className: "drill lbr" },
    rc("button", { type: "button", className: "lbr-back", onClick: onBack }, icon("M19 12H5M12 19l-7-7 7-7"), "Back to Project Control"),
    rc(ExpenseInboxMount, { folderId, label: project && project.name || "", kind: "labor" }),
    rc("div", { className: "lbr-head" },
      rc("div", { className: "lbr-title" }, rc("h2", null, "Labor"), rc("p", null, lead + ".")),
      rc("div", { className: "lbr-top" },
        !_staff() && rc("button", { type: "button", className: "lbr-btn" + (moreOpen ? " on" : ""), "aria-expanded": moreOpen, onClick: () => { setMoreOpen(!moreOpen); setSoaOpen(false); } },
          "Print and settings", rc("span", { className: "lbr-turn" + (moreOpen ? " up" : "") }, icon(DOWN, 15))),
        !_staff() && rc("button", { type: "button", className: "lbr-btn", onClick: _pcMoneyAction(() => window.lcOpenNew && window.lcOpenNew(lcSeg)) }, "New contract"),
        rc("button", { type: "button", className: "lbr-btn go", onClick: () => openAddEntry("labor", childMonths, activeFolder) }, icon("M12 5v14M5 12h14"), "Add payment"))),
    !_staff() && moreOpen ? rc("div", { className: "lbr-more" },
      rc("div", { className: "lbr-tiles" },
        tile("Print a statement", vendors ? "Pick a company. Shows every payment it got." : "Pick a worker. Shows every payment they got.", () => setSoaOpen(!soaOpen), soaOpen ? "on" : ""),
        // TWO blank forms (settings/workerAgreement and settings/outsourceAgreement);
        // this edits the one the open tab prints on.
        tile("Blank agreement form", vendors ? "Change the form that every Out Source agreement is printed on." : "Change the form that every worker agreement is printed on.",
          () => window.lcOpenAgrTemplate && window.lcOpenAgrTemplate(lcSeg)),
        tile("Download the list", "All payments shown here, for Excel.", exportCsv),
        tile("Business settings", "Company name, logos and bank details on printed receipts.", () => window.invOpenSettings && window.invOpenSettings())),
      soaOpen ? rc("div", { className: "lbr-pick" },
        rc("h3", null, "Whose statement do you want to print?"),
        people.some((p) => p.all.length) ? rc("div", { className: "lbr-tiles" }, people.filter((p) => p.all.length).map((p) => rc("button", {
            key: p.key, type: "button", className: "lbr-tile", onClick: () => { setSoaOpen(false); if (!_staff()) window.printWorkerLaborSOA && window.printWorkerLaborSOA(p.key, project.id, lcSeg); } },
          rc("span", { className: "lbr-tile-t" }, p.label),
          rc("span", { className: "lbr-tile-s" }, nPays(p.all.length) + ", " + money(sum(p.all, "amount"))))))
          : rc("p", { className: "lbr-facts" }, "No payments yet, so there is nothing to print.")) : null) : null,
    rc("div", { className: "lbr-find" },
      rc("div", { className: "lbr-seg", role: "group", "aria-label": "Workers or Out Source" },
        [["labor", "Workers"], ["outsource", "Out Source"]].map(([key, label]) => rc("button", { key, type: "button", "aria-pressed": lcSeg === key,
          className: lcSeg === key ? "on" : "", onClick: () => setLcSeg(key) }, label))),
      rc("label", { className: "lbr-search" }, icon("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5"),
        rc("input", { type: "search", placeholder: "Find a worker or job", "aria-label": "Find a worker or job", value: searchQuery, onChange: (e) => setSearchQuery(e.target.value) })),
      rc("select", { className: "lbr-kind", "aria-label": "Which payments to show", value: tab, onChange: (e) => setTab(e.target.value) },
        rc("option", { value: "all" }, "All payments"), rc("option", { value: "direct" }, "Work pay only"), rc("option", { value: "liability" }, "Government contributions only"))),
    people.length ? rc("div", { className: "lbr-sum" },
      !_staff() && nJobs ? rc("div", { className: "lbr-due" },
        rc("h3", null, "Still to pay"),
        rc("p", { className: "lbr-big" }, rc("b", null, money(totLeft)), rc("span", null, nOwed ? "to " + nPeople(nOwed) : "Everyone is fully paid")),
        rc("div", { className: "lbr-track", "aria-hidden": "true" }, rc("i", { style: { width: (totInside / totAgreed * 100).toFixed(1) + "%" } })),
        rc("p", { className: "lbr-note" }, money(totInside) + " of " + money(totAgreed) + " agreed price is paid, for " + many(nJobs, "job", "jobs"))) : null,
      rc("div", { className: "lbr-got" },
        rc("h3", null, "Paid so far"),
        rc("p", { className: "lbr-big" }, rc("b", null, money(totInside + totOver + totLoose)), rc("span", null, "to " + nPeople(people.filter((p) => p.paidCap + p.loose > 0).length))),
        !_staff() && nJobs ? rc("dl", null, figure("Within the agreed price", totInside),
          totOver > 0 ? figure("Over the agreed price", totOver, "neg") : null,
          totLoose > 0 ? figure("Pay with no agreed price", totLoose) : null) : null)) : null,
    groups.map((g) => rc("section", { key: g.title, className: "lbr-group" },
      g.title ? rc("h3", { className: "lbr-gtitle" + (g.kind === "over" ? " neg" : "") }, g.title, rc("span", null, " " + nPeople(g.list.length))) : null,
      rc("ul", { className: "lbr-list" }, g.list.map(card)))),
    shown.length ? null : rc("p", { className: "lbr-empty" }, people.length ? "Nobody here matches. Check the spelling, or choose “All payments”."
      : vendors ? "No one is here yet. " + (_staff() ? "Press “Add payment” to record a payment." : "Press “New contract” to add a company and the price you agreed on.")
      : "No one is here yet. Press “Add payment” to record a payment" + (_staff() ? "." : ", or “New contract” to agree on a price for a job.")));
}
// Receipt thumbnail for a photo-free list row: fetches that row's photo only
// once the cell scrolls into view, so a long table never loads them all at once.
function LazyReceiptThumb({ m, onOpen }) {
  const [url, setUrl] = React.useState(m.firstReceipt || "");
  const [failed, setFailed] = React.useState(false);
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (_staff()) return;
    if (m.firstReceipt) { setUrl(m.firstReceipt); return; }
    setUrl("");
    if (!m.lazyImages || !ref.current) return;
    let cancelled = false;
    const load = () => pcHydrateExpense(m).then((f) => { if (!cancelled) setUrl(f.firstReceipt || ""); }).catch(() => { if (!cancelled) setFailed(true); });
    if (typeof IntersectionObserver === "undefined") { load(); return () => { cancelled = true; }; }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((en) => en.isIntersecting)) return;
      io.disconnect();
      load();
    }, { rootMargin: "200px" });
    io.observe(ref.current);
    return () => { cancelled = true; io.disconnect(); };
  }, [m.id, m.firstReceipt, m.lazyImages]);
  if (_staff()) return null;
  const box = { width: 44, height: 44, borderRadius: 6, cursor: "pointer", border: "1px solid #e5e7eb", display: "block" };
  if (url) {
    return /* @__PURE__ */ React.createElement("img", { src: url, alt: "Receipt", loading: "lazy", onClick: () => onOpen({ ...m, firstReceipt: url }), style: { ...box, objectFit: "cover" } });
  }
  return /* @__PURE__ */ React.createElement("span", { ref, onClick: () => onOpen(m), title: failed ? "Couldn't load — click to retry" : "Loading receipt…", style: { ...box, background: "#f3f4f6", display: "flex", alignItems: "center", justifyContent: "center", color: "#9ca3af", fontSize: 11 } }, failed ? "!" : "…");
}
function DocPill({ m, k, label, title }) {
  const attached = !!m.docs[k];
  const openUrl = (url) => {
    if (window._receiptStore) {
      window._receiptStore[`docpill_${m.id}_${k}`] = { images: [url], name: `${title} \u2014 ${m.name}` };
      if (typeof window.openLightbox === "function") window.openLightbox(`docpill_${m.id}_${k}`, 0);
    } else {
      window.open(url, "_blank");
    }
  };
  const onClick = (e) => {
    e.stopPropagation();
    if (_staff()) return;
    if (attached && m.docUrls[k]) {
      openUrl(m.docUrls[k]);
    } else if (attached && m.lazyImages) {
      pcHydrateExpense(m).then((f) => f.docUrls[k] && openUrl(f.docUrls[k])).catch(() => alert("Couldn't load this document \u2014 check your connection and try again."));
    } else {
      if (typeof window.openEditExpenseModal === "function") window.openEditExpenseModal(m.id);
    }
  };
  return /* @__PURE__ */ React.createElement(
    "span",
    {
      className: "pc-doc-pill" + (_staff() ? "" : " clickable") + (attached ? " done" : ""),
      title: _staff() ? `${title} — ${attached ? "attached" : "missing"}` : attached ? `${title} \u2014 click to view` : `${title} \u2014 click to attach`,
      onClick: _staff() ? undefined : onClick,
      role: _staff() ? undefined : "button"
    },
    label
  );
}
function openRowSupportingDocs(m) {
  if (_staff()) return;
  const order = [
    { k: "po", label: "Purchase Order" },
    { k: "dr", label: "Delivery Receipt" },
    { k: "si", label: "Supplier Invoice" },
    { k: "pay", label: "Payment Receipt" }
  ];
  const receipts = Array.isArray(m.receipts) ? m.receipts : [];
  const docImgs = order.filter((o) => m.docUrls && m.docUrls[o.k]).map((o) => m.docUrls[o.k]);
  const images = [...receipts, ...docImgs];
  if (!images.length) {
    if (typeof window.showExpNotif === "function") {
      window.showExpNotif("No images attached yet \u2014 open Edit to add a receipt or PO/DR/SI/PR document.", "info");
    } else {
      alert("No images attached yet for this entry.");
    }
    return;
  }
  if (window._receiptStore && typeof window.openLightbox === "function") {
    const key = `rowdocs_${m.id}`;
    window._receiptStore[key] = { images, name: `${m.name} \u2014 Attachments` };
    window.openLightbox(key, 0);
  } else {
    window.open(images[0], "_blank");
  }
}
function MaterialDrill({ project, onBack, materialTx, childMonths, activeFolder, folderId }) {
  const printMaterialReceipt = (m) => {
    if (_staff()) return;
    const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const amountFmt = "\u20B1 " + peso(m.amount);
    const dateStr = m.date || "\u2014";
    const docs = m.docs || {};
    const supplierBlock = m.supplier ? '<div class="item-supplier">Supplier: ' + esc(m.supplier) + "</div>" : "";
    const docFlags = [];
    if (docs.po) docFlags.push(" \u2713 Purchase Order");
    if (docs.dr) docFlags.push(" \u2713 Delivery Receipt");
    if (docs.si) docFlags.push(" \u2713 Supplier Invoice");
    if (docs.pay) docFlags.push(" \u2713 Payment Receipt");
    const docsLine = docFlags.length ? docFlags.join("") : " (none attached)";
    const printedOn = (/* @__PURE__ */ new Date()).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" });
    const w = window.open("", "_blank");
    if (!w) {
      alert("Allow popups for this site to print the material receipt.");
      return;
    }
    const html = "<!DOCTYPE html><html><head><title>Material Receipt \u2014 " + esc(m.name || "") + '</title><style>body{font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#111;padding:36px;max-width:680px;margin:0 auto;}.header{border-bottom:2px solid #1A5C3A;padding-bottom:14px;margin-bottom:22px;}.doc-title{font-size:20px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:#1A5C3A;margin:0;}.doc-subtitle{font-size:12px;color:#6b7280;margin-top:4px;}.meta{margin-bottom:20px;font-size:12.5px;}.meta-row{display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #f1f5f9;}.meta-label{color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.04em;font-size:11px;}.meta-value{color:#111;font-weight:600;text-align:right;}.item-block{background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:18px 20px;margin-bottom:18px;}.item-name{font-size:18px;font-weight:700;color:#111;margin-bottom:6px;}.item-supplier{font-size:13px;color:#6b7280;}.total-row{display:flex;justify-content:space-between;align-items:center;padding:14px 0;border-top:2px solid #111;margin-top:6px;}.total-label{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;}.total-amount{font-size:22px;font-weight:800;color:#1A5C3A;}.docs{margin-top:18px;font-size:12px;color:#374151;}.docs strong{color:#111;}.signature{margin-top:48px;display:flex;justify-content:space-between;gap:60px;}.sig-line{flex:1;border-top:1px solid #111;padding-top:6px;font-size:11px;text-align:center;color:#6b7280;text-transform:uppercase;letter-spacing:.06em;}.footer{margin-top:28px;padding-top:14px;border-top:1px solid #e5e7eb;font-size:10.5px;color:#9ca3af;text-align:center;}@media print { body { padding:18px; } }</style></head><body><div class="header"><h1 class="doc-title">Material Expense Receipt</h1><div class="doc-subtitle">Internal record \xB7 for cost-tracking purposes only</div></div><div class="meta"><div class="meta-row"><span class="meta-label">Project</span><span class="meta-value">' + esc(project.name || "\u2014") + '</span></div><div class="meta-row"><span class="meta-label">Project Code</span><span class="meta-value">' + esc(project.code || "\u2014") + '</span></div><div class="meta-row"><span class="meta-label">Expense Date</span><span class="meta-value">' + esc(dateStr) + '</span></div><div class="meta-row"><span class="meta-label">Reference</span><span class="meta-value">' + esc(m.ref || m.id || "\u2014") + '</span></div></div><div class="item-block"><div class="item-name">' + esc(m.name || "Material Item") + "</div>" + supplierBlock + '</div><div class="total-row"><span class="total-label">Total Amount</span><span class="total-amount">' + esc(amountFmt) + '</span></div><div class="docs"><strong>Supporting Documents:</strong>' + esc(docsLine) + '</div><div class="signature"><div class="sig-line">Prepared By</div><div class="sig-line">Verified By</div></div><div class="footer">Generated by DAC&#39;s Portal &middot; ' + esc(printedOn) + "</div></body></html>";
    w.document.write(html);
    w.document.close();
    setTimeout(function() {
      w.print();
    }, 400);
  };
  const share = (amount) => project.revenue > 0 ? (Number(amount) / project.revenue * 100).toFixed(2) + "%" : "—";
  // One expense split across billing periods is ONE row here, not "(1/2)" and
  // "(2/2)" (expense-split-rows.js). Display only — Spent still adds every part.
  const displayTx = React.useMemo(
    () => typeof window.expGroupSplitRows === "function" ? window.expGroupSplitRows(materialTx, "name") : materialTx,
    [materialTx]
  );
  const count = displayTx.length;
  // Counted per expense, so a split's documents (kept on part 1) count once.
  const dc = React.useMemo(() => displayTx.reduce((acc, e) => {
    const d = e.docs || {};
    if (d.po) acc.po++;
    if (d.dr) acc.dr++;
    if (d.si) acc.si++;
    if (d.pay) acc.pay++;
    return acc;
  }, { po: 0, dr: 0, si: 0, pay: 0 }), [displayTx]);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [docFilter, setDocFilter] = React.useState("all");
  const [detailsItem, setDetailsItem] = React.useState(null);
  // Date range filter — a display filter only, like the search box. Counts in the
  // header and Spent never move; the category subtotals and the CSV follow it.
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
  const billingByProjectId = React.useMemo(() => {
    const monthNum = (m) => {
      const map2 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
      const s = String(m || "").toLowerCase().slice(0, 3);
      return map2[s] || 99;
    };
    const sorted = [...childMonths || []].sort((a, b) => {
      const ya = +a.year || 0, yb = +b.year || 0;
      if (ya !== yb) return ya - yb;
      return monthNum(a.month) - monthNum(b.month);
    });
    // A Cover (president-funded) period reads "3 (Cover)", so every
    // "Billing #…" label below says where the money really came from.
    const map = /* @__PURE__ */ new Map();
    sorted.forEach((m, i) => map.set(m.id, m.fundingType === "president" ? i + 1 + " (Cover)" : i + 1));
    return map;
  }, [childMonths]);
  // "Billing #1 ₱5,000 · Billing #1 (Cover) ₱3,000" for a split expense. Staff
  // see each billing period once — no pesos per part and no Cover: the parts
  // would show how much budget was left.
  const splitChargedTo = (m) => {
    const label = (p) => {
      if (!p.projectId) return "No billing period";
      const n = billingByProjectId.get(p.projectId);
      return n ? "Billing #" + n : "Billing period";
    };
    const shown = _staff() ? m._parts.filter((p, i, all) => all.findIndex((q) => label(q) === label(p)) === i) : m._parts;
    const parts = shown.map((p, i) => /* @__PURE__ */ React.createElement(React.Fragment, { key: p.id || i }, i > 0 && " \xB7 ", /* @__PURE__ */ React.createElement("b", { style: { color: "var(--ink-2)", fontWeight: 600 } }, label(p) + (!_staff() && p.coverExpense ? " (Cover)" : "")), _staff() ? "" : " ₱" + peso(p.amount)));
    return /* @__PURE__ */ React.createElement(React.Fragment, null, parts, m._partial && " \xB7 part of a larger expense");
  };
  // A purchase (0096) is edited / voided as a whole. An older split is changed
  // part by part, from the details window.
  const isOldSplit = (m) => !!m._parts && !(window.expIsPurchaseRow && window.expIsPurchaseRow(m)) && !(window.expIsStockCostRow && window.expIsStockCostRow(m));
  // "From purchase" (0096: edit / void it as a purchase) and "Office review"
  // (its month had no billing period, so it sits on Cover until the office
  // reviews it). The review flags load separately — re-render when they land.
  const [, setReviewTick] = React.useState(0);
  React.useEffect(() => {
    const onFlags = () => setReviewTick((n) => n + 1);
    window.addEventListener("dacs:pur-review-flags", onFlags);
    if (typeof window.expPurReloadFlags === "function") window.expPurReloadFlags();
    return () => window.removeEventListener("dacs:pur-review-flags", onFlags);
  }, []);
  const tagStyle = (bg, color, border) => ({ display: "inline-flex", alignItems: "center", padding: "1px 7px", borderRadius: 999, background: bg, color, fontSize: 10.5, fontWeight: 700, border: "1px solid " + border, whiteSpace: "nowrap" });
  const purchaseTags = (m) => {
    if (window.expIsStockCostRow && window.expIsStockCostRow(m)) {
      return /* @__PURE__ */ React.createElement("span", { title: "Moved from stock — the main owner approved where its cost goes. Only the main owner reverses it (Requests → Stock).", style: tagStyle("#f0f9ff", "#0369a1", "#bae6fd") }, "Stock cost move");
    }
    if (!(window.expIsPurchaseRow && window.expIsPurchaseRow(m))) return null;
    const review = typeof window.expPurNeedsReview === "function" && (m._parts || [m]).some((p) => window.expPurNeedsReview(p.purchaseLineId));
    // 2A-3a (Q16): a change this account sent to the owner, not yet decided.
    const waiting = typeof window.expPurPendingChange === "function" && (m._parts || [m]).some((p) => window.expPurPendingChange(p.purchaseLineId || p.purchaseChargeId));
    // 2A-4a (0102): how the purchase was paid — owner/admin only, never staff,
    // and never part of Spent (the badge reads a separate owner-only list).
    const payState = !_staff() && typeof window.expPurPayBadge === "function" && window.expPurPayBadge((m._parts || [m]).map((p) => p.purchaseLineId || p.purchaseChargeId).find(Boolean));
    const payTag = payState && { unpaid: ["Unpaid", "#fef2f2", "#b91c1c", "#fecaca"], partial: ["Partially paid", "#fefce8", "#a16207", "#fde68a"], paid: ["Paid", "#f0fdf4", "#15803d", "#bbf7d0"], overpaid: ["Overpaid", "#fef2f2", "#b91c1c", "#fecaca"] }[payState];
    return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("span", { title: "Recorded as a purchase — edit or void it to change it", style: tagStyle("#eef2ff", "#3730a3", "#c7d2fe") }, "From purchase"), review && /* @__PURE__ */ React.createElement("span", { title: "No billing period for its month — charged to Cover until the office reviews it", style: tagStyle("#fff7ed", "#c2410c", "#fed7aa") }, "Office review"), waiting && /* @__PURE__ */ React.createElement("span", { title: "You sent a change of this purchase to the owner — open the row to withdraw it", style: tagStyle("#fefce8", "#a16207", "#fde68a") }, "Waiting for the owner"), payTag && /* @__PURE__ */ React.createElement("span", { title: "How this purchase was paid (Requests → Purchasing). Payments never change Spent.", style: tagStyle(payTag[1], payTag[2], payTag[3]) }, payTag[0]));
  };
  const openReceiptThumb = (m) => {
    if (_staff()) return;
    if (!m.firstReceipt && m.lazyImages) {
      pcHydrateExpense(m).then((f) => f.firstReceipt && openReceiptThumb(f)).catch(() => alert("Couldn't load this receipt — check your connection and try again."));
      return;
    }
    if (!m.firstReceipt) return;
    if (window._receiptStore && typeof window.openLightbox === "function") {
      const key = `thumb_${m.id}`;
      window._receiptStore[key] = { images: [m.firstReceipt], name: `Receipt \u2014 ${m.name}` };
      window.openLightbox(key, 0);
    } else {
      window.open(m.firstReceipt, "_blank");
    }
  };
  const filteredTx = React.useMemo(() => {
    let result = displayTx;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      // Amounts too: "2718", "2,718", "₱ 2,718.00" all find ₱2,718. Only the amount
      // the viewer can see — a stock cost move's pesos are hidden from staff, so
      // searching numbers must not find it for them either (_hideStockCost).
      const num = q.replace(/[₱,\s]/g, "").replace(/^php/, "");
      const amountQuery = /^\d+(\.\d*)?$/.test(num) ? num.replace(/\.$/, "") : "";
      const amountMatches = (m) => {
        if (!amountQuery || _hideStockCost(m)) return false;
        const a = Number(m.amount) || 0;
        return String(a).includes(amountQuery) || a.toFixed(2).includes(amountQuery);
      };
      result = result.filter(
        (m) => (m.name || "").toLowerCase().includes(q) || (m.category || "").toLowerCase().includes(q) || amountMatches(m)
      );
    }
    if (docFilter === "incomplete") {
      result = result.filter((m) => {
        const d = m.docs || {};
        return !(d.po && d.dr && d.si && d.pay);
      });
    } else if (docFilter === "complete") {
      result = result.filter((m) => {
        const d = m.docs || {};
        return d.po && d.dr && d.si && d.pay;
      });
    }
    if (dateFrom || dateTo) {
      // Picked backwards (To before From)? Read it as the same range.
      const [lo, hi] = dateFrom && dateTo && dateFrom > dateTo ? [dateTo, dateFrom] : [dateFrom, dateTo];
      // The day the Date column shows, as a local YYYY-MM-DD key built from local
      // parts — never toISOString(), which rolls a PH date back a day.
      const dayKey = (m) => {
        const s = String(m.dateTime || m.date || "");
        if (!s) return "";
        const d = new Date(s.includes("T") && s.length > 10 ? s : s.slice(0, 10) + "T00:00:00");
        if (isNaN(d.getTime())) return s.slice(0, 10);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      };
      result = result.filter((m) => {
        const k = dayKey(m);
        return !!k && (!lo || k >= lo) && (!hi || k <= hi);
      });
    }
    return result;
  }, [displayTx, searchQuery, docFilter, dateFrom, dateTo]);
  const MAT_PALETTE = ["#157a52", "#c8a45a", "#7f9cb0", "#9fb98a", "#b0907f", "#8a7fb0", "#5e9d80", "#c0564a"];
  const matCatColor = (name) => { let n = 0; const x = String(name || ""); for (let i = 0; i < x.length; i++) n = (n * 31 + x.charCodeAt(i)) >>> 0; return MAT_PALETTE[n % MAT_PALETTE.length]; };
  // Groups are ordered by the NEWEST entry each one holds, most recent first —
  // so the category you just added to rises to the top of the table instead of
  // sitting wherever its running total happened to rank. (It used to sort by
  // total spend, which is why "Bank" stayed pinned at the top no matter what
  // you entered: it simply had the biggest number.)
  // Rows INSIDE a group stay newest-first too, from allMaterialTx's date sort.
  const byCategory = React.useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    filteredTx.forEach((m) => {
      const cat = (m.category || "Uncategorized").trim() || "Uncategorized";
      const cur = map.get(cat) || { amt: 0, latest: "" };
      cur.amt += Number(m.amount) || 0;
      // dateTime is a full ISO timestamp, so plain string compare orders it
      // correctly and is precise to the minute — `date` is only the day.
      const when = String(m.dateTime || m.date || "");
      if (when > cur.latest) cur.latest = when;
      map.set(cat, cur);
    });
    return Array.from(map.entries())
      .map(([cat, v]) => ({ cat, amt: v.amt, latest: v.latest }))
      // Same-day categories fall back to the name, so the order is never
      // arbitrary when two groups share their newest date.
      .sort((a, b) => b.latest.localeCompare(a.latest) || a.cat.localeCompare(b.cat));
  }, [filteredTx]);
  const groupedTx = React.useMemo(() => {
    const order = byCategory.map((r) => r.cat);
    const byCat = /* @__PURE__ */ new Map();
    filteredTx.forEach((m) => {
      const cat = (m.category || "Uncategorized").trim() || "Uncategorized";
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(m);
    });
    const flat = [];
    order.forEach((cat) => {
      const items = byCat.get(cat) || [];
      const total = items.reduce((s, m) => s + _shownAmount(m), 0);
      const pctContract = project.revenue > 0 ? total / project.revenue * 100 : 0;
      flat.push({ kind: "header", cat, total, pctContract, count: items.length });
      items.forEach((m) => flat.push({ kind: "item", m }));
    });
    return flat;
  }, [filteredTx, byCategory, project.revenue]);
  const exportCsv = () => {
    if (_staff()) return;
    const headers = ["Date", "Description", "Category", "Amount (PHP)", "PO", "DR", "SI", "PR"];
    const csvEsc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const rows = filteredTx.map((m) => {
      const d = m.docs || {};
      return [
        m.date || "",
        m.name || "",
        m.category || "",
        Number(m.amount) || 0,
        d.po ? "Yes" : "No",
        d.dr ? "Yes" : "No",
        d.si ? "Yes" : "No",
        d.pay ? "Yes" : "No"
      ].map(csvEsc).join(",");
    });
    const csv = [headers.map(csvEsc).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `materials-${project.code || "export"}-${_ovhdLocalToday()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  };
  const pillBase = { padding: "6px 12px", borderRadius: 99, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "1px solid #e5e7eb", background: "#fff", color: "#6b7280", whiteSpace: "nowrap" };
  const pillActive = { ...pillBase, background: "#1A5C3A", color: "#fff", borderColor: "#1A5C3A" };
  return /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("section", { className: "drill" }, /* @__PURE__ */ React.createElement("button", { className: "back-btn", onClick: onBack, title: "Go back to Project Control" }, Ico.arrowL, " Back to Project Control"), /* @__PURE__ */ React.createElement(ExpenseInboxMount, { folderId, label: project && project.name || "", kind: "material" }), /* @__PURE__ */ React.createElement("div", { className: "drill-head" }, /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "eyebrow", style: { marginBottom: 8 } }, "Material Cost \xB7 Transaction History"), /* @__PURE__ */ React.createElement("h2", null, "Materials", /* @__PURE__ */ React.createElement("span", { style: { fontFamily: "var(--sans)", color: "var(--brand-green)", fontWeight: 700, fontSize: "22px", letterSpacing: "0.02em", marginLeft: 18, background: "rgba(26,90,58,0.12)", padding: "8px 20px", borderRadius: "999px", whiteSpace: "nowrap", verticalAlign: "middle", fontVariantNumeric: "tabular-nums" } }, project.revenue > 0 && !_staff() ? (project.material / project.revenue * 100).toFixed(1) + "%" : "\u2014")), /* @__PURE__ */ React.createElement("div", { className: "sub" }, project.name, " \xB7 ", project.code)), /* @__PURE__ */ React.createElement("button", { className: "btn-primary", onClick: () => openAddEntry("material", childMonths, activeFolder) }, Ico.plus, " Add Expense")), /* @__PURE__ */ React.createElement("div", { className: "drill-stats" }, /* @__PURE__ */ React.createElement("div", { className: "drill-stat" }, /* @__PURE__ */ React.createElement("div", { className: "lbl" }, "Purchase Order"), /* @__PURE__ */ React.createElement("div", { className: "val" }, dc.po, " / ", count)), /* @__PURE__ */ React.createElement("div", { className: "drill-stat" }, /* @__PURE__ */ React.createElement("div", { className: "lbl" }, "Delivery Receipt"), /* @__PURE__ */ React.createElement("div", { className: "val" }, dc.dr, " / ", count)), /* @__PURE__ */ React.createElement("div", { className: "drill-stat" }, /* @__PURE__ */ React.createElement("div", { className: "lbl" }, "Supplier Invoice"), /* @__PURE__ */ React.createElement("div", { className: "val" }, dc.si, " / ", count)), _staff() ? null : /* @__PURE__ */ React.createElement("div", { className: "drill-stat" }, /* @__PURE__ */ React.createElement("div", { className: "lbl" }, "Material Total \xB7 Actual"), /* @__PURE__ */ React.createElement("div", { className: "val total" }, "\u20B1 ", peso(project.material)), project.awMaterial > 0 && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: "var(--ink-3)", marginTop: 4 } }, "incl. \u20B1 ", peso(project.awMaterial), " Additional Works \u2014 not listed below"))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "14px 4px 4px" } }, /* @__PURE__ */ React.createElement("div", { style: { position: "relative", flex: "1 1 220px", minWidth: 200, maxWidth: 380 } }, /* @__PURE__ */ React.createElement(
    "input",
    {
      type: "text",
      placeholder: "Search description, category or amount\u2026",
      value: searchQuery,
      onChange: (e) => setSearchQuery(e.target.value),
      "aria-label": "Search material transactions",
      style: { width: "100%", padding: "8px 12px 8px 32px", border: "1.5px solid #e5e7eb", borderRadius: 8, fontSize: 13, outline: "none", boxSizing: "border-box", fontFamily: "inherit" }
    }
  ), /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "#9ca3af", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", style: { position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" } }, /* @__PURE__ */ React.createElement("circle", { cx: "11", cy: "11", r: "8" }), /* @__PURE__ */ React.createElement("path", { d: "m21 21-4.3-4.3" }))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("button", { type: "button", style: docFilter === "all" ? pillActive : pillBase, onClick: () => setDocFilter("all") }, "All"), /* @__PURE__ */ React.createElement("button", { type: "button", style: docFilter === "incomplete" ? pillActive : pillBase, onClick: () => setDocFilter("incomplete") }, "Missing docs"), /* @__PURE__ */ React.createElement("button", { type: "button", style: docFilter === "complete" ? pillActive : pillBase, onClick: () => setDocFilter("complete") }, "Fully documented")), /* @__PURE__ */ React.createElement("div", { title: "Show only entries dated in this range", style: { display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 6px 3px 10px", border: "1.5px solid " + (dateFrom || dateTo ? "#1A5C3A" : "#e5e7eb"), borderRadius: 8, background: "#fff" } }, /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: dateFrom || dateTo ? "#1A5C3A" : "#9ca3af", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", style: { flex: "none" } }, /* @__PURE__ */ React.createElement("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "16", y1: "2", x2: "16", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "2", x2: "8", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "3", y1: "10", x2: "21", y2: "10" })), /* @__PURE__ */ React.createElement("input", { type: "date", value: dateFrom, max: dateTo || void 0, onChange: (e) => setDateFrom(e.target.value), "aria-label": "From date", style: { border: "none", outline: "none", background: "transparent", fontSize: 12.5, fontFamily: "inherit", color: "var(--ink-2)", padding: "4px 0", width: 122 } }), /* @__PURE__ */ React.createElement("span", { style: { fontSize: 12, color: "#9ca3af" } }, "to"), /* @__PURE__ */ React.createElement("input", { type: "date", value: dateTo, min: dateFrom || void 0, onChange: (e) => setDateTo(e.target.value), "aria-label": "To date", style: { border: "none", outline: "none", background: "transparent", fontSize: 12.5, fontFamily: "inherit", color: "var(--ink-2)", padding: "4px 0", width: 122 } }), (dateFrom || dateTo) && /* @__PURE__ */ React.createElement("button", { type: "button", title: "Clear the date filter", "aria-label": "Clear the date filter", onClick: () => { setDateFrom(""); setDateTo(""); }, style: { border: "none", background: "#f3f4f6", color: "#6b7280", borderRadius: 99, width: 20, height: 20, lineHeight: "20px", padding: 0, fontSize: 13, cursor: "pointer", flex: "none" } }, "\xD7")), /* @__PURE__ */ React.createElement("div", { style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 } }, /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11.5, color: "var(--ink-3)" } }, filteredTx.length, " of ", count), !_staff() && /* @__PURE__ */ React.createElement(
    "button",
    {
      type: "button",
      onClick: exportCsv,
      title: "Export the currently visible rows as CSV",
      style: { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 14px", borderRadius: 8, border: "1.5px solid #d1fae5", background: "#f0fdf4", color: "#059669", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }
    },
    /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }), /* @__PURE__ */ React.createElement("polyline", { points: "7 10 12 15 17 10" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "15", x2: "12", y2: "3" })),
    "Export CSV"
  ))), /* @__PURE__ */ React.createElement("div", { style: { display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: "4px 16px", fontSize: 11.5, color: "var(--ink-3)", margin: "10px 4px 6px" } }, /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", { style: { color: "var(--ink-2)" } }, "PO"), " Purchase Order"), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", { style: { color: "var(--ink-2)" } }, "DR"), " Delivery Receipt"), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", { style: { color: "var(--ink-2)" } }, "SI"), " Supplier Invoice"), /* @__PURE__ */ React.createElement("span", null, /* @__PURE__ */ React.createElement("b", { style: { color: "var(--ink-2)" } }, "PR"), " Payment Receipt")), /* @__PURE__ */ React.createElement("table", { className: "tx-table" }, /* @__PURE__ */ React.createElement("thead", null, /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("th", { style: { width: 170 } }, "Date"), /* @__PURE__ */ React.createElement("th", null, "Description"), /* @__PURE__ */ React.createElement("th", null, "Category"), /* @__PURE__ */ React.createElement("th", { style: { width: 160 } }, "Documents"), /* @__PURE__ */ React.createElement("th", { className: "right", style: { width: 140 } }, "Amount"), /* @__PURE__ */ React.createElement("th", { style: { width: 70 } }, "Receipt"), /* @__PURE__ */ React.createElement("th", { style: { width: 140 } }, "Actions"))), /* @__PURE__ */ React.createElement("tbody", null, filteredTx.length === 0 && /* @__PURE__ */ React.createElement("tr", null, /* @__PURE__ */ React.createElement("td", { colSpan: 7, style: { padding: "24px 12px", textAlign: "center", color: "var(--ink-3)" } }, count === 0 ? "No expense entries in this period." : "No transactions match the current search/filter.")), groupedTx.map((row, i) => {
    if (row.kind === "header") {
      const col = matCatColor(row.cat);
      return /* @__PURE__ */ React.createElement("tr", { key: "cat_" + row.cat + "_" + i, style: { background: "#faf9f7" } }, /* @__PURE__ */ React.createElement("td", { colSpan: 4, style: { padding: "10px 16px" } }, /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 8, font: "600 12.5px 'IBM Plex Sans'", color: "var(--ink)" } }, /* @__PURE__ */ React.createElement("span", { style: { width: 9, height: 9, borderRadius: 3, background: col, flex: "none" } }), row.cat, /* @__PURE__ */ React.createElement("span", { style: { fontWeight: 400, color: "var(--ink-3)" } }, "(", row.count, ")"))), /* @__PURE__ */ React.createElement("td", { className: "right", style: { padding: "10px 16px" } }, /* @__PURE__ */ React.createElement("span", { style: { font: "700 13px 'IBM Plex Sans'", color: "var(--ink)" } }, ["₱ ", peso(row.total)]), _staff() ? null : /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, fontWeight: 700, color: "var(--brand-green)", marginTop: 2 } }, row.pctContract.toFixed(2), "% of contract")), /* @__PURE__ */ React.createElement("td", { colSpan: 2 }));
    }
    const m = row.m;
    const billingNum = billingByProjectId.get(m.projectId);
    return /* @__PURE__ */ React.createElement("tr", { key: m.id || i, className: "row", onClick: () => setDetailsItem(m), title: "Click to view item details" }, /* @__PURE__ */ React.createElement("td", { style: { fontSize: 12.5, color: "var(--ink-2)", whiteSpace: "nowrap" } }, fmtDateTime(m.dateTime || m.date)), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("div", { className: "name" }, m.name), /* @__PURE__ */ React.createElement(PaymentTag, { method: m.paymentMethod }), purchaseTags(m)), (billingNum || m._parts) && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11.5, color: "var(--ink-3)", marginTop: 3, display: "inline-flex", alignItems: "center", gap: 5 } }, /* @__PURE__ */ React.createElement("svg", { width: "11", height: "11", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "16", y1: "2", x2: "16", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "2", x2: "8", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "3", y1: "10", x2: "21", y2: "10" })), "Charged to \xB7 ", m._parts ? splitChargedTo(m) : /* @__PURE__ */ React.createElement("b", { style: { color: "var(--ink-2)", fontWeight: 600 } }, "Billing #", billingNum))),/* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13, color: "var(--ink-2)" } }, m.category || "\u2014")), /* @__PURE__ */ React.createElement("td", null, /* @__PURE__ */ React.createElement("div", { className: "pc-docs-row", title: "Purchase Order \xB7 Delivery Receipt \xB7 Supplier Invoice \xB7 Payment Receipt" }, /* @__PURE__ */ React.createElement(DocPill, { m, k: "po", label: "PO", title: "Purchase Order" }), /* @__PURE__ */ React.createElement(DocPill, { m, k: "dr", label: "DR", title: "Delivery Receipt" }), /* @__PURE__ */ React.createElement(DocPill, { m, k: "si", label: "SI", title: "Supplier Invoice" }), /* @__PURE__ */ React.createElement(DocPill, { m, k: "pay", label: "PR", title: "Payment Receipt" }))), /* @__PURE__ */ React.createElement("td", { className: "right" }, /* @__PURE__ */ React.createElement("span", { className: "amt" }, _hideStockCost(m) ? "—" : ["\u20B1 ", peso(m.amount)]), _staff() ? null : /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, color: "var(--ink-3)", marginTop: 2 } }, project.revenue > 0 ? (Number(m.amount) / project.revenue * 100).toFixed(2) + "% of contract" : "\u2014")), /* @__PURE__ */ React.createElement("td", { onClick: (e) => e.stopPropagation() }, !_staff() && (m.firstReceipt || m.lazyImages) ? /* @__PURE__ */ React.createElement(LazyReceiptThumb, { m, onOpen: openReceiptThumb }) : /* @__PURE__ */ React.createElement("span", { style: { color: "#d1d5db", fontSize: 11 } }, "\u2014")), /* @__PURE__ */ React.createElement("td", null, !_staff() && /* @__PURE__ */ React.createElement("button", { className: "pc-row-icon", title: "Print receipt for this material expense", onClick: (e) => {
      e.stopPropagation();
      printMaterialReceipt(m);
    } }, Ico.receipt || "\u{1F9FE}"), /* @__PURE__ */ React.createElement("button", { className: "pc-row-icon", title: isOldSplit(m) ? "Edit \u2014 choose which part" : "Edit", onClick: (e) => {
      e.stopPropagation();
      if (isOldSplit(m)) { setDetailsItem(m); return; }
      window.openEditExpenseModal && window.openEditExpenseModal(m.id);
    } }, Ico.pencil || "\u270E"), /* @__PURE__ */ React.createElement("button", { className: "pc-row-icon pc-row-icon-danger", title: isOldSplit(m) ? "Delete \u2014 choose which part" : "Delete", onClick: (e) => {
      e.stopPropagation();
      if (isOldSplit(m)) { setDetailsItem(m); return; }
      window.deleteExpense && window.deleteExpense(m.id);
    } }, Ico.trash || "\u{1F5D1}")));
  })))), detailsItem && /* @__PURE__ */ React.createElement(
    ItemDetailsModal,
    {
      item: detailsItem,
      billingNum: billingByProjectId.get(detailsItem.projectId),
      billingOf: (pid) => billingByProjectId.get(pid),
      onClose: () => setDetailsItem(null),
      onOpenImage: openReceiptThumb,
      onPrint: printMaterialReceipt
    }
  ));
}
function ItemDetailsModal({ item, billingNum, billingOf, onClose, onOpenImage, onPrint }) {
  // A split expense: one line per part. An older split is edited / deleted
  // part by part here; a purchase (0096) is edited / voided as a whole.
  // Staff see the parts without pesos or Cover (the row's total stays).
  const oldSplit = !!item._parts && !(window.expIsPurchaseRow && window.expIsPurchaseRow(item));
  const partsList = item._parts ? /* @__PURE__ */ React.createElement("div", { style: { display: "flex", flexDirection: "column", gap: 6 } }, item._parts.map((p, i) => {
    const n = p.projectId && billingOf ? billingOf(p.projectId) : null;
    const btn = { padding: "3px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "1px solid #e5e7eb", background: "#fff", color: "#374151" };
    return /* @__PURE__ */ React.createElement("div", { key: p.id || i, style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" } }, /* @__PURE__ */ React.createElement("b", null, !p.projectId ? "No billing period" : n ? "Billing #" + n : "Billing period"), /* @__PURE__ */ React.createElement("span", null, _staff() ? "" : ["\u20B1 ", peso(p.amount)]), !_staff() && p.coverExpense && /* @__PURE__ */ React.createElement("span", { style: { fontSize: 11, color: "#b45309", fontWeight: 600 } }, "Cover"), oldSplit && /* @__PURE__ */ React.createElement("button", { type: "button", style: btn, onClick: () => {
      onClose();
      window.openEditExpenseModal && window.openEditExpenseModal(p.id);
    } }, "Edit"), oldSplit && /* @__PURE__ */ React.createElement("button", { type: "button", style: { ...btn, color: "#b91c1c", borderColor: "#fecaca" }, onClick: () => {
      onClose();
      window.deleteExpense && window.deleteExpense(p.id);
    } }, "Delete"));
  }), item._partial && /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: "#6b7280" } }, "Other parts are outside this view.")) : null;
  // A photo-free list row: load its photos for the Attachments grid.
  const [full, setFull] = React.useState(item.lazyImages ? null : item);
  React.useEffect(() => {
    if (_staff()) return;
    if (!item.lazyImages) { setFull(item); return; }
    setFull(null);
    let cancelled = false;
    pcHydrateExpense(item).then((f) => { if (!cancelled) setFull(f); }).catch(() => { if (!cancelled) setFull(item); });
    return () => { cancelled = true; };
  }, [item]);
  const m = full || item;
  const receipts = Array.isArray(m.receipts) ? m.receipts : [];
  const docOrder = [
    { k: "po", label: "Purchase Order" },
    { k: "dr", label: "Delivery Receipt" },
    { k: "si", label: "Supplier Invoice" },
    { k: "pay", label: "Payment Receipt" }
  ];
  const docImgs = docOrder.filter((o) => m.docUrls && m.docUrls[o.k]).map((o) => ({ url: m.docUrls[o.k], label: o.label }));
  const allImages = _staff() ? [] : [
    ...receipts.map((url, i) => ({ url, label: `Receipt ${i + 1}` })),
    ...docImgs
  ];
  const openImg = (url, label) => {
    if (_staff()) return;
    if (window._receiptStore && typeof window.openLightbox === "function") {
      const key = `details_${m.id}`;
      window._receiptStore[key] = { images: allImages.map((x) => x.url), name: `${m.name} \u2014 ${label}` };
      const idx = allImages.findIndex((x) => x.url === url);
      window.openLightbox(key, idx >= 0 ? idx : 0);
    } else {
      window.open(url, "_blank");
    }
  };
  const Row = ({ label, children }) => /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 12, padding: "10px 0", borderBottom: "1px solid #f3f4f6" } }, /* @__PURE__ */ React.createElement("div", { style: { width: 130, fontSize: 12, color: "#6b7280", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", flexShrink: 0 } }, label), /* @__PURE__ */ React.createElement("div", { style: { flex: 1, fontSize: 14, color: "#111827" } }, children));
  return /* @__PURE__ */ React.createElement("div", { onClick: onClose, style: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" } }, /* @__PURE__ */ React.createElement("div", { onClick: (e) => e.stopPropagation(), style: { background: "#fff", borderRadius: 14, maxWidth: 720, width: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.3)" } }, /* @__PURE__ */ React.createElement("div", { style: { padding: "20px 24px", borderBottom: "1px solid #e5e7eb", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, position: "sticky", top: 0, background: "#fff", zIndex: 1, borderRadius: "14px 14px 0 0" } }, /* @__PURE__ */ React.createElement("div", { style: { flex: 1, minWidth: 0 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 11, color: "#6b7280", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 4 } }, "Item Details"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 20, fontWeight: 700, color: "#111827", wordBreak: "break-word" } }, m.name)), /* @__PURE__ */ React.createElement("button", { onClick: onClose, "aria-label": "Close", style: { background: "#f3f4f6", border: "none", width: 32, height: 32, borderRadius: 8, fontSize: 18, cursor: "pointer", color: "#6b7280", lineHeight: 1, flexShrink: 0 } }, "\xD7")), /* @__PURE__ */ React.createElement("div", { style: { padding: "8px 24px 20px" } }, /* @__PURE__ */ React.createElement(Row, { label: "Amount" }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 22, fontWeight: 700, color: "#1A5C3A" } }, _hideStockCost(m) ? "—" : ["\u20B1 ", peso(m.amount)])), /* @__PURE__ */ React.createElement(Row, { label: "Date & Time" }, fmtDateTime(m.dateTime || m.date)), /* @__PURE__ */ React.createElement(Row, { label: "Category" }, m.category || /* @__PURE__ */ React.createElement("span", { style: { color: "#d1d5db" } }, "\u2014")), /* @__PURE__ */ React.createElement(Row, { label: "Payment" }, /* @__PURE__ */ React.createElement(PaymentTag, { method: m.paymentMethod }), " ", !m.paymentMethod && /* @__PURE__ */ React.createElement("span", { style: { color: "#d1d5db" } }, "\u2014")), m.quantity > 1 && /* @__PURE__ */ React.createElement(Row, { label: "Quantity" }, m.quantity), partsList ? /* @__PURE__ */ React.createElement(Row, { label: "Charged To" }, partsList) : billingNum && /* @__PURE__ */ React.createElement(Row, { label: "Charged To" }, /* @__PURE__ */ React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 6 } }, /* @__PURE__ */ React.createElement("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "16", y1: "2", x2: "16", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "2", x2: "8", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "3", y1: "10", x2: "21", y2: "10" })), /* @__PURE__ */ React.createElement("b", null, "Billing #", billingNum))), /* @__PURE__ */ React.createElement(Row, { label: "Documents" }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } }, docOrder.map((o) => {
    const has = !!(m.docs && m.docs[o.k]);
    return /* @__PURE__ */ React.createElement("span", { key: o.k, title: o.label, style: { padding: "3px 8px", borderRadius: 6, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.05em", background: has ? "#dcfce7" : "#f3f4f6", color: has ? "#166534" : "#9ca3af", border: "1px solid", borderColor: has ? "#86efac" : "#e5e7eb" } }, o.k === "pay" ? "PR" : o.k.toUpperCase(), " ", has ? "\u2713" : "\u2014");
  }))), m.notes && /* @__PURE__ */ React.createElement(Row, { label: "Notes" }, /* @__PURE__ */ React.createElement("div", { style: { whiteSpace: "pre-wrap", color: "#374151" } }, m.notes)), m.ref && /* @__PURE__ */ React.createElement(Row, { label: "Reference" }, /* @__PURE__ */ React.createElement("code", { style: { fontSize: 12, color: "#6b7280" } }, m.ref)), !full && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 18, fontSize: 12.5, color: "#9ca3af" } }, "Loading attachments…"), allImages.length > 0 && /* @__PURE__ */ React.createElement("div", { style: { marginTop: 18 } }, /* @__PURE__ */ React.createElement("div", { style: { fontSize: 12, color: "#6b7280", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 10 } }, "Attachments (", allImages.length, ")"), /* @__PURE__ */ React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))", gap: 10 } }, allImages.map((img, i) => /* @__PURE__ */ React.createElement("div", { key: i, onClick: () => openImg(img.url, img.label), style: { cursor: "pointer", borderRadius: 8, overflow: "hidden", border: "1px solid #e5e7eb", background: "#f9fafb" } }, /* @__PURE__ */ React.createElement("img", { src: img.url, alt: img.label, loading: "lazy", style: { width: "100%", height: 90, objectFit: "cover", display: "block" } }), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 10.5, color: "#6b7280", padding: "4px 6px", textAlign: "center" } }, img.label)))))), /* @__PURE__ */ React.createElement("div", { style: { padding: "14px 24px", borderTop: "1px solid #e5e7eb", display: "flex", gap: 8, justifyContent: "flex-end", position: "sticky", bottom: 0, background: "#fff", borderRadius: "0 0 14px 14px" } }, !_staff() && /* @__PURE__ */ React.createElement("button", { onClick: _pcMoneyAction(() => onPrint && onPrint(m)), style: { padding: "8px 14px", borderRadius: 8, border: "1px solid #e5e7eb", background: "#fff", color: "#374151", fontSize: 13, fontWeight: 600, cursor: "pointer" } }, "Print Receipt"), !oldSplit && /* @__PURE__ */ React.createElement("button", { onClick: () => {
    onClose();
    window.openEditExpenseModal && window.openEditExpenseModal(m.id);
  }, style: { padding: "8px 14px", borderRadius: 8, border: "1px solid #1A5C3A", background: "#1A5C3A", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" } }, "Edit"))));
}
function PaymentTag({ method }) {
  if (!method) return null;
  const key = String(method).toLowerCase().trim();
  const styles = {
    gcash: { bg: "#ede9fe", color: "#5b21b6" },
    // purple (GCash brand-ish)
    lalamove: { bg: "#dbeafe", color: "#1e40af" },
    // blue (Lalamove brand-ish)
    bank: { bg: "#dcfce7", color: "#166534" },
    // green
    cash: { bg: "#fef3c7", color: "#92400e" },
    // amber
    card: { bg: "#fce7f3", color: "#9f1239" },
    // pink
    bdo: { bg: "#dbeafe", color: "#1e40af" },
    bpi: { bg: "#fee2e2", color: "#991b1b" },
    paymaya: { bg: "#dcfce7", color: "#166534" },
    maya: { bg: "#dcfce7", color: "#166534" }
  };
  const s = styles[key] || { bg: "#f3f4f6", color: "#374151" };
  return /* @__PURE__ */ React.createElement("span", { style: { display: "inline-block", padding: "2px 8px", borderRadius: 6, fontSize: 9.5, fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", background: s.bg, color: s.color } }, method);
}
function periodCutoff(period) {
  const now = /* @__PURE__ */ new Date();
  if (period === "All Time") return null;
  if (period === "Last 30 days") {
    const d = new Date(now);
    d.setDate(d.getDate() - 30);
    return d;
  }
  if (period === "This Month") {
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  if (period === "Quarter to Date") {
    const q = Math.floor(now.getMonth() / 3) * 3;
    return new Date(now.getFullYear(), q, 1);
  }
  if (period === "Year to Date") {
    return new Date(now.getFullYear(), 0, 1);
  }
  return null;
}
function filterByPeriod(rows, period) {
  const cutoff = periodCutoff(period);
  if (!cutoff) return rows;
  return rows.filter((r) => {
    if (!r.date) return false;
    const d = new Date(r.date.length === 10 ? r.date + "T00:00:00" : r.date);
    return !isNaN(d) && d >= cutoff;
  });
}
// OJT office accounts (0129): inside a Project Control workspace they see only
// Materials, Overhead and Additional Works. Every other view — the dashboard,
// Labor, billing periods — maps to Materials. Owners and plain staff are untouched.
const _ojt = () => _staff() && typeof window !== "undefined" && window.currentIsOjt === true;
const _OJT_VIEWS = ["material", "overhead", "additionalWorks"];
const _ojtView = (v) => _OJT_VIEWS.indexOf(v) >= 0 ? v : "material";
function OjtStrip({ view, onOpen, hasAdditionalWorks }) {
  const rc = React.createElement;
  const tabs = [["material", "Materials"], ["overhead", "Overhead"]];
  if (hasAdditionalWorks) tabs.push(["additionalWorks", "Additional Works"]);
  return rc("div", { className: "lc2-seg ojt-strip", style: { display: "flex", gap: 8, background: "#f6f5f2", border: "1px solid #ecebe6", borderRadius: 13, padding: 5, margin: "0 0 14px", maxWidth: 480 } },
    tabs.map(([key, label]) => {
      const on = view === key;
      return rc("button", {
        key, type: "button", onClick: () => onOpen(key), "aria-pressed": on,
        style: {
          flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
          borderRadius: 10, padding: 11, cursor: "pointer", fontSize: 13.5, fontWeight: 700,
          fontFamily: "inherit", transition: "all .15s",
          background: on ? "#eaf4ef" : "transparent",
          border: "1.5px solid " + (on ? "#157a52" : "transparent"),
          color: on ? "#0f6342" : "#7c7b75"
        }
      }, label);
    })
  );
}
function PortalApp() {
  const [t, setTweak] = window.useTweaks({ accent: "#1A5C3A", dark: false, panelExpanded: true });
  const [period, setPeriod] = React.useState("All Time");
  const [view, setRawView] = React.useState("dashboard");
  // OJT accounts: only Materials / Overhead / Additional Works exist (see _ojtView).
  const shownView = _ojt() ? _ojtView(view) : view;
  const setView = (v) => setRawView(_ojt() ? _ojtView(v) : v);
  const [foldersRaw, setFoldersRaw] = React.useState([]);
  const [monthsRaw, setMonthsRaw] = React.useState([]);
  const [payrollRaw, setPayrollRaw] = React.useState([]);
  const [expensesRaw, setExpensesRaw] = React.useState([]);
  const [overheadRaw, setOverheadRaw] = React.useState([]);
  const [additionalWorksRaw, setAdditionalWorksRaw] = React.useState([]);
  const folderBudgetRef = React.useRef({});
  const projectBudgetRef = React.useRef({});
  const projectPaymentRef = React.useRef({});
  const allocationPolicyRef = React.useRef({});
  const allocationRef = React.useRef({});
  const [allocationMap, setAllocationMap] = React.useState({});
  const [allocationAdjustments, setAllocationAdjustments] = React.useState([]);
  const [isStaff, setIsStaff] = React.useState(false);
  const [isOwner, setIsOwner] = React.useState(false);
  const [boqRaw, setBoqRaw] = React.useState([]);
  const [laborContractsRaw, setLaborContractsRaw] = React.useState([]);
  const [inboxRaw, setInboxRaw] = React.useState([]);
  // Project Management projects linked to a Project Control folder (folderId set
  // via the PM "Add/Edit Construction Project" modal) — lets a labor contract's
  // "paid" total also count payments logged through PM's Daily Expenses, which
  // otherwise live only in weeklyBills and are invisible to this portal.
  const [pmProjectsRaw, setPmProjectsRaw] = React.useState([]);
  const [pmWeeklyBillsRaw, setPmWeeklyBillsRaw] = React.useState([]);
  const [projectId, setProjectId] = React.useState(null);
  React.useEffect(() => {
    window._activeProjectFolderId = projectId || null;
  }, [projectId]);
  React.useEffect(() => {
    window.pcOpenFolder = (id) => {
      if (id) setProjectId(id);
    };
    return () => {
      if (window.pcOpenFolder) delete window.pcOpenFolder;
    };
  }, []);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(null);
  const [authUid, setAuthUid] = React.useState(() => firebase.auth().currentUser && firebase.auth().currentUser.uid || null);
  const [ownerId, setOwnerId] = React.useState(null);
  React.useEffect(() => {
    const unsub = firebase.auth().onAuthStateChanged((u) => {
      setAuthUid(u ? u.uid : null);
      if (!u) {
        setOwnerId(null);
        setIsOwner(false);
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);
  React.useEffect(() => {
    if (!authUid || typeof db === "undefined") {
      setOwnerId(null);
      return;
    }
    let cancelled = false;
    db.collection("users").doc(authUid).get().then((doc) => {
      if (cancelled) return;
      const data = doc.exists ? doc.data() : null;
      const role = data && data.role || "owner";
      const eff = role === "staff" && data.ownerUid ? data.ownerUid : authUid;
      window.currentDataUserId = eff;
      setIsStaff(role === "staff");
      setIsOwner(role === "owner");
      setOwnerId(eff);
    }).catch(() => {
      if (!cancelled) {
        setIsStaff(false);
        setIsOwner(true);
        setOwnerId(authUid);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authUid]);
  React.useEffect(() => {
    if (!ownerId || typeof db === "undefined") return;
    setLoading(true);
    const dataUid = ownerId;
    let done = 0;
    const totalNeeded = 4;
    const onAny = () => {
      done++;
      if (done >= totalNeeded) setLoading(false);
    };
    const onErr = (e) => setError(e.message || "Failed to load project data");
    const unsubs = [
      db.collection("folders").where("userId", "==", dataUid).onSnapshot(
        (s) => {
          setFoldersRaw(s.docs.map((d) => ({ id: d.id, ...d.data(), totalBudget: folderBudgetRef.current[d.id] || 0, ...(isOwner ? { allocationPolicy: allocationPolicyRef.current[d.id] || null } : {}) })));
          onAny();
        },
        onErr
      ),
      db.collection("projects").where("userId", "==", dataUid).onSnapshot(
        (s) => {
          setMonthsRaw(pfNumberDownpayments(s.docs.map((d) => ({ id: d.id, ...d.data(), monthlyBudget: projectBudgetRef.current[d.id] || 0, payment: projectPaymentRef.current[d.id] || null, ...(isOwner ? { allocationPolicy: d.data().fundingType === "president" ? null : allocationRef.current[d.id] || null } : {}) }))));
          onAny();
        },
        onErr
      ),
      // Receipt photos are inline base64 (~14 MB across both tables) — load the
      // rows without them; a row's photos are fetched on demand (pcHydrateExpense).
      db.collection("expenses").where("userId", "==", dataUid).omit(PC_EXPENSE_IMAGE_FIELDS).onSnapshot(
        (s) => {
          _pcFullExpense.clear();
          setExpensesRaw(s.docs.map((d) => ({ id: d.id, ...d.data() })));
          onAny();
        },
        onErr
      ),
      db.collection("payroll").where("userId", "==", dataUid).omit("receiptImages").onSnapshot(
        (s) => {
          setPayrollRaw(s.docs.map((d) => ({ id: d.id, ...d.data() })));
          onAny();
        },
        onErr
      )
    ];
    return () => unsubs.forEach((u) => u && u());
  }, [ownerId, isOwner]);
  React.useEffect(() => {
    if (!ownerId || typeof db === "undefined" || !isOwner) {
      allocationPolicyRef.current = {};
      allocationRef.current = {};
      setAllocationMap({});
      setAllocationAdjustments([]);
      setFoldersRaw((prev) => prev.map(({ allocationPolicy, ...folder }) => folder));
      setMonthsRaw((prev) => prev.map(({ allocationPolicy, ...month }) => month));
      return;
    }
    const dataUid = ownerId;
    const unsubs = [
      db.collection("projectControlAllocationPolicies").where("userId", "==", dataUid).onSnapshot((s) => {
        const m = {};
        s.docs.forEach((d) => { m[d.id] = d.data(); });
        allocationPolicyRef.current = m;
        setFoldersRaw((prev) => prev.map((f) => ({ ...f, allocationPolicy: m[f.id] || null })));
      }, () => {
      }),
      db.collection("projectControlBillingAllocations").where("userId", "==", dataUid).onSnapshot((s) => {
        const m = {};
        s.docs.forEach((d) => { m[d.id] = d.data(); });
        allocationRef.current = m;
        setAllocationMap(m);
        setMonthsRaw((prev) => prev.map((p) => ({ ...p, allocationPolicy: p.fundingType === "president" ? null : m[p.id] || null })));
      }, () => {
      }),
      db.collection("billingAllocationAdjustments").where("userId", "==", dataUid).onSnapshot((s) => {
        setAllocationAdjustments(s.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, () => {
      })
    ];
    return () => unsubs.forEach((u) => u && u());
  }, [ownerId, isOwner]);
  const visibleAllocationMap = React.useMemo(() => {
    if (!isOwner) return {};
    const active = {};
    monthsRaw.forEach((period) => {
      if (period.fundingType !== "president" && allocationMap[period.id]) active[period.id] = allocationMap[period.id];
    });
    return active;
  }, [isOwner, monthsRaw, allocationMap]);
  React.useEffect(() => {
    if (!ownerId || typeof db === "undefined") return;
    const dataUid = ownerId;
    const unsubs = [
      db.collection("folderBudgets").where("userId", "==", dataUid).onSnapshot((s) => {
        const m = {};
        s.docs.forEach((d) => {
          m[d.id] = d.data().totalBudget || 0;
        });
        folderBudgetRef.current = m;
        setFoldersRaw((prev) => prev.map((f) => ({ ...f, totalBudget: m[f.id] || 0 })));
      }, () => {
      }),
      db.collection("projectBudgets").where("userId", "==", dataUid).onSnapshot((s) => {
        const m = {}, pay = {};
        s.docs.forEach((d) => {
          m[d.id] = d.data().monthlyBudget || 0;
          pay[d.id] = typeof window.bpPaymentOf === "function" ? window.bpPaymentOf(d.data()) : null;
        });
        projectBudgetRef.current = m;
        projectPaymentRef.current = pay;
        setMonthsRaw((prev) => prev.map((p) => ({ ...p, monthlyBudget: m[p.id] || 0, payment: pay[p.id] || null })));
      }, () => {
      }),
      db.collection("overheadExpenses").where("userId", "==", dataUid).onSnapshot((s) => {
        setOverheadRaw(s.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, () => {
      }),
      db.collection("additionalWorks").where("userId", "==", dataUid).onSnapshot((s) => {
        setAdditionalWorksRaw(s.docs.map((d) => ({ id: d.id, ...d.data() })));
      }, () => {
      })
    ];
    return () => unsubs.forEach((u) => u && u());
  }, [ownerId, isStaff]);
  React.useEffect(() => {
    if (!ownerId || typeof db === "undefined") return;
    const skip = () => {
    };
    const unsubs = [
      db.collection("boqDocuments").where("userId", "==", ownerId).onSnapshot(
        (s) => setBoqRaw(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        skip
      ),
      db.collection("laborContracts").where("userId", "==", ownerId).onSnapshot(
        (s) => setLaborContractsRaw(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        skip
      ),
      db.collection("constructionProjects").onSnapshot(
        (s) => setPmProjectsRaw(s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.folderId)),
        skip
      ),
      db.collection("expenseInbox").where("system", "==", "pc").onSnapshot(
        (s) => setInboxRaw(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        skip
      )
    ];
    return () => unsubs.forEach((u) => u && u());
  }, [ownerId]);
  React.useEffect(() => {
    if (projectId) setView("dashboard");
  }, [projectId]);
  const activeFolder = foldersRaw.find((f) => f.id === projectId);
  const childMonths = React.useMemo(
    () => monthsRaw.filter((m) => m.folderId === projectId).map(mapMonthlyProject),
    [monthsRaw, projectId]
  );
  const childMonthIds = React.useMemo(() => new Set(childMonths.map((m) => m.id)), [childMonths]);
  const allLaborTx = React.useMemo(
    () => payrollRaw.filter((p) => childMonthIds.has(p.projectId)).map(mapPayrollDoc).sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [payrollRaw, childMonthIds]
  );
  const allMaterialTx = React.useMemo(
    () => expensesRaw.filter((e) => childMonthIds.has(e.projectId) || !e.projectId && e.folderId === projectId).map(mapExpenseDoc).sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [expensesRaw, childMonthIds, projectId]
  );
  // Soft-deleted rows (deleted from the admin Overhead page) must not resurface here.
  const overheadRows = React.useMemo(
    () => (overheadRaw || []).filter((e) => e.folderId === projectId && !e.deletedAt && e.scope !== "company"),
    [overheadRaw, projectId]
  );
  // Operating costs honour the SAME period filter as labor and materials. Without
  // this, picking "This Month" would compare this month's labor+material against
  // ALL-TIME overhead and report a nonsense margin.
  const overheadRowsTx = React.useMemo(() => filterByPeriod(overheadRows, period), [overheadRows, period]);
  const overheadTx = React.useMemo(
    () => overheadRowsTx.map((e) => ({ id: e.id, folderId: e.folderId, billingPeriodId: e.billingPeriodId || null, history: e.history, category: e.category || "Uncategorized", amount: Number(e.amount) || 0, date: (e.date || "").toString().slice(0, 10), description: e.description || "", receiptImages: Array.isArray(e.receiptImages) ? e.receiptImages : null, inputtedBy: e.inputtedBy || null, inputtedByName: e.inputtedByName || null, inputtedAt: e.inputtedAt || null, receiptUrl: e.receiptUrl || "", pettyCashBy: e.pettyCashBy || null })).sort((a, b) => (b.date || "").localeCompare(a.date || "")),
    [overheadRowsTx]
  );
  const childFolders = React.useMemo(
    () => foldersRaw.filter((f) => f.parentFolderId === projectId),
    [foldersRaw, projectId]
  );
  // Additional Works child folders honour the SAME period filter as the parent.
  // Without this, "This Month" mixed this month's parent costs with the children's
  // ALL-TIME costs inside a single total.
  const childFolderStats = React.useMemo(
    () => childFolders.map((cf) => {
      const cfMonths = monthsRaw.filter((m) => m.folderId === cf.id).map(mapMonthlyProject);
      const cfMonthIds = new Set(cfMonths.map((m) => m.id));
      const cfLabor = filterByPeriod(payrollRaw.filter((p) => cfMonthIds.has(p.projectId)).map(mapPayrollDoc), period);
      const cfMaterial = filterByPeriod(expensesRaw.filter((e) => cfMonthIds.has(e.projectId) || !e.projectId && e.folderId === cf.id).map(mapExpenseDoc), period);
      const cfOverhead = filterByPeriod((overheadRaw || []).filter((e) => e.folderId === cf.id && !e.deletedAt), period);
      return { ...buildProject(cf, cfMonths, cfLabor, cfMaterial, cfOverhead), raw: cf };
    }),
    [childFolders, monthsRaw, payrollRaw, expensesRaw, overheadRaw, period]
  );
  const additionalWorksTotal = childFolderStats.reduce((s, c) => s + c.revenue, 0);
  const laborTx = React.useMemo(() => filterByPeriod(allLaborTx, period), [allLaborTx, period]);
  const materialTx = React.useMemo(() => filterByPeriod(allMaterialTx, period), [allMaterialTx, period]);
  // Indirect pay is Overhead, not Labor — so it shows in the Overhead drill and is
  // kept out of the Labor drill / worker tracker / contract drawdown. Splitting the
  // list here (rather than in each drill) keeps every screen on the same numbers.
  const laborOnlyTx = React.useMemo(() => laborTx.filter((t) => !_isOverheadPay(t)), [laborTx]);
  const overheadLaborTx = React.useMemo(() => laborTx.filter(_isOverheadPay), [laborTx]);
  const contractPayroll = React.useMemo(() => allLaborTx.filter((t) => t.type !== "indirect"), [allLaborTx]);
  // ALL-TIME overhead for the OCM allowance comparison — the allowance covers
  // the whole job, so this deliberately ignores the period filter.
  const allTimeOverheadSpent = React.useMemo(
    () => overheadRows.reduce((s, e) => s + (Number(e.amount) || 0), 0)
        + allLaborTx.filter(_isOverheadPay).reduce((s, t) => s + (t.amount || 0), 0),
    [overheadRows, allLaborTx]
  );
  const projects = React.useMemo(
    () => foldersRaw.filter((f) => !f.parentFolderId).map((f) => buildProject(f, [], [], [])),
    [foldersRaw]
  );
  const overheadTotal = overheadTx.reduce((s2, e) => s2 + (Number(e.amount) || 0), 0);
  const project = activeFolder ? (() => {
    const base = buildProject(activeFolder, childMonths, laborTx, materialTx, overheadRowsTx);
    const childRevenue = childFolderStats.reduce((s, c) => s + c.revenue, 0);
    const childLabor = childFolderStats.reduce((s, c) => s + c.labor, 0);
    const childMaterial = childFolderStats.reduce((s, c) => s + c.material, 0);
    const childAllocated = childFolderStats.reduce((s, c) => s + c.allocated, 0);
    const childOverhead = childFolderStats.reduce((s, c) => s + (c.overhead || 0), 0);
    const childOverheadExp = childFolderStats.reduce((s, c) => s + (c.overheadBreakdown ? c.overheadBreakdown.expenses : 0), 0);
    const childOverheadLabor = childFolderStats.reduce((s, c) => s + (c.overheadBreakdown ? c.overheadBreakdown.indirectLabor : 0), 0);
    const childLb = childFolderStats.reduce((acc, c) => ({
      direct: acc.direct + c.laborBreakdown.direct,
      indirect: acc.indirect + c.laborBreakdown.indirect,
      liability: acc.liability + c.laborBreakdown.liability,
      liabilityIndirect: acc.liabilityIndirect + (c.laborBreakdown.liabilityIndirect || 0)
    }), { direct: 0, indirect: 0, liability: 0, liabilityIndirect: 0 });
    const merged = {
      ...base,
      revenue: base.revenue + childRevenue,
      labor: base.labor + childLabor,
      material: base.material + childMaterial,
      // Display only: the Materials screen notes the Additional Works share,
      // since its list shows this project's own rows.
      awMaterial: childMaterial,
      allocated: base.allocated + childAllocated,
      overhead: base.overhead + childOverhead,
      overheadBreakdown: {
        indirectLabor: base.overheadBreakdown.indirectLabor + childOverheadLabor,
        expenses: base.overheadBreakdown.expenses + childOverheadExp
      },
      laborBreakdown: {
        direct: base.laborBreakdown.direct + childLb.direct,
        indirect: base.laborBreakdown.indirect + childLb.indirect,
        liability: base.laborBreakdown.liability + childLb.liability,
        liabilityIndirect: base.laborBreakdown.liabilityIndirect + childLb.liabilityIndirect,
        total: base.laborBreakdown.total + (childLb.direct + childLb.indirect + childLb.liability)
      }
    };
    merged.spent = _projSpent(merged);
    merged.completion = _folderCompletion(boqRaw, activeFolder.id);
    return merged;
  })() : null;
  const parentFolder = activeFolder && activeFolder.parentFolderId
    ? foldersRaw.find((f) => f.id === activeFolder.parentFolderId) || null
    : null;
  // Keep raw cost fields while giving both allocation consumers the same date scope.
  const allocationCosts = React.useMemo(() => ({
    payrollRaw: filterByPeriod(payrollRaw.map(p => ({ ...p, date: mapPayrollDoc(p).date })), period),
    expensesRaw: filterByPeriod(expensesRaw.map(e => ({ ...e, date: mapExpenseDoc(e).date })), period),
    overheadRaw: filterByPeriod(overheadRaw, period)
  }), [payrollRaw, expensesRaw, overheadRaw, period]);
  const allocationSummary = isOwner && project ? _pcAllocationSummary(
    project, monthsRaw.map(mapMonthlyProject),
    allocationCosts.payrollRaw, allocationCosts.expensesRaw,
    allocationCosts.overheadRaw, visibleAllocationMap,
    [project.id, ...childFolders.map(f => f.id)]
  ) : null;
  // One finance view per render (js/project-finance.js): the hero, the cost
  // card, the print and the billing periods all read it. Months of the project
  // AND its Additional Works children, matched by id; allocation snapshots for
  // owners only.
  const financeMonths = React.useMemo(() => {
    const ids = new Set([projectId, ...childFolders.map((f) => f.id)]);
    return monthsRaw.filter((m) => ids.has(m.folderId)).map(mapMonthlyProject);
  }, [monthsRaw, projectId, childFolders]);
  const finance = project ? _pcFinance(project, { period, today: new Date(), periods: financeMonths,
    allocationMap: isOwner ? visibleAllocationMap : null }) : null;
  // The first page's budgets, owner only: one model for the to-do, the budget bars, the reserve and the billing table.
  const isAdditionalWorks = !!(activeFolder && activeFolder.parentFolderId);
  const billingTable = isOwner && project ? pfBillingTable({ periods: financeMonths, payroll: allocationCosts.payrollRaw,
    expenses: allocationCosts.expensesRaw, overhead: allocationCosts.overheadRaw, allocationMap: visibleAllocationMap,
    folderId: projectId, childFolderIds: childFolders.map((f) => f.id), allTime: period === "All Time" }) : null;
  const folderContracts = React.useMemo(
    () => laborContractsRaw.filter((c) => c.folderId === projectId),
    [laborContractsRaw, projectId]
  );
  // PM project(s) explicitly linked to this folder (folderId set in the PM
  // project modal). Usually zero or one, but a folder isn't a unique key on
  // constructionProjects.folderId, so this stays a list to be safe.
  const linkedPmProjects = React.useMemo(
    () => pmProjectsRaw.filter((p) => p.folderId === projectId),
    [pmProjectsRaw, projectId]
  );
  React.useEffect(() => {
    if (!linkedPmProjects.length || typeof db === "undefined") {
      setPmWeeklyBillsRaw([]);
      return;
    }
    let cancelled = false;
    Promise.all(
      linkedPmProjects.map((p) =>
        db.collection("constructionProjects").doc(p.id).collection("weeklyBills").get()
          .then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() })))
          .catch(() => [])
      )
    ).then((groups) => {
      if (!cancelled) setPmWeeklyBillsRaw(groups.flat());
    });
    return () => {
      cancelled = true;
    };
  }, [linkedPmProjects]);
  // Payments made through PM's Daily Expenses (weeklyBills entries), summed per
  // labor contract id — merged into folder contracts' "paid" below so a contract
  // paid off via Project Management also reads as paid/Completed here.
  const pmPaidByContractId = React.useMemo(() => {
    const map = {};
    pmWeeklyBillsRaw.forEach((b) => {
      (Array.isArray(b.entries) ? b.entries : []).forEach((e) => {
        if (e.type === "labor" && e.contractId) {
          map[e.contractId] = (map[e.contractId] || 0) + (Number(e.amount) || 0);
        }
      });
    });
    return map;
  }, [pmWeeklyBillsRaw]);
  // Pending inbox receipts for this folder, grouped the same way the drill panels
  // route them: labor → Labor, overhead → Overhead, everything else (materials +
  // untyped) → Material. Drives the "to encode" mark on each module card.
  const inboxPending = React.useMemo(() => {
    const c = { labor: 0, material: 0, overhead: 0 };
    inboxRaw.forEach((it) => {
      if (it.folderId !== projectId || it.status === "encoded") return;
      if (it.entryType === "labor") c.labor++;
      else if (it.entryType === "overhead") c.overhead++;
      else c.material++;
    });
    return c;
  }, [inboxRaw, projectId]);
  // folderId → total pending receipts, for the "receipts waiting" mark on every
  // project picker (folders landing combo, topbar switcher).
  const inboxByFolder = React.useMemo(() => {
    const m = {};
    inboxRaw.forEach((it) => {
      if (it.status === "encoded" || !it.folderId) return;
      m[it.folderId] = (m[it.folderId] || 0) + 1;
    });
    return m;
  }, [inboxRaw]);
  const folderPayrollAll = React.useMemo(
    () => payrollRaw.filter((p) => childMonthIds.has(p.projectId)),
    [payrollRaw, childMonthIds]
  );
  React.useEffect(() => {
    if (typeof window.lcSyncFromPortal === "function") {
      window.lcSyncFromPortal(projectId, folderContracts, folderPayrollAll);
    }
  }, [projectId, folderContracts, folderPayrollAll]);
  const billing = React.useMemo(() => {
    if (!activeFolder) return null;
    const boqMatches = boqRaw.filter((x) => x.folderId === activeFolder.id);
    const boqDoc = boqMatches.slice().sort((a, b) => (b.costItems && b.costItems.length || 0) - (a.costItems && a.costItems.length || 0))[0] || null;
    const boqContract = boqDoc ? boqGrandTotal(boqDoc.costItems) : 0;
    const boqAcc = boqDoc ? boqAccTotal(boqDoc.costItems) : 0;
    return { linked: !!boqDoc, folderId: activeFolder.id, accPct: boqContract > 0 ? boqAcc / boqContract * 100 : 0 };
  }, [activeFolder, boqRaw]);
  if (!authUid) {
    return /* @__PURE__ */ React.createElement("div", { className: "app" }, /* @__PURE__ */ React.createElement("main", { className: "main" }, /* @__PURE__ */ React.createElement("div", { style: { padding: "80px 0", textAlign: "center", color: "var(--ink-3)" } }, "Sign in to view Project Control.")));
  }
  if (loading) {
    return /* @__PURE__ */ React.createElement("div", { className: "app" }, /* @__PURE__ */ React.createElement("main", { className: "main" }, /* @__PURE__ */ React.createElement("div", { style: { padding: "80px 0", textAlign: "center", color: "var(--ink-3)" } }, "Loading project data\u2026")));
  }
  if (error) {
    return /* @__PURE__ */ React.createElement("div", { className: "app" }, /* @__PURE__ */ React.createElement("main", { className: "main" }, /* @__PURE__ */ React.createElement("div", { style: { padding: "80px 0", textAlign: "center", color: "#c0392b" } }, "Error: ", error)));
  }
  if (!project) {
    return /* @__PURE__ */ React.createElement("div", { className: "app" }, /* @__PURE__ */ React.createElement("main", { className: "main" }, /* @__PURE__ */ React.createElement(
      FoldersGrid,
      {
        folders: projects,
        foldersRaw,
        monthsRaw,
        payrollRaw,
        expensesRaw,
        overheadRaw,
        boqRaw,
        // Opening a folder is what marks it "recent" — merely flicking through
        // the selector or the arrows doesn't, or the list would reshuffle
        // underneath you while you were still browsing it.
        onPickFolder: (id) => { _pcTouchFolder(id); setProjectId(id); },
        inboxByFolder
      }
    )));
  }
  return /* @__PURE__ */ React.createElement("div", { className: "app" }, /* @__PURE__ */ React.createElement("main", { className: "main" }, /* @__PURE__ */ React.createElement(
    PageHead,
    {
      project,
      projects,
      onSelectProject: setProjectId,
      period,
      onPeriod: setPeriod,
      onBackToGrid: () => setProjectId(null),
      parentFolder,
      inboxByFolder,
      additionalWorksTotal,
      periodCount: childMonths.length,
      finance,
      ...(isOwner ? { allocationSummary } : {})
    }
  ), _ojt() && React.createElement(OjtStrip, { view: shownView, onOpen: setView, hasAdditionalWorks: childFolderStats.length > 0 }), shownView === "dashboard" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(ProjectLedger, { project, inboxPending, finance }), React.createElement("div", { className: "cbg" },
    React.createElement("header", { className: "cbg-head" }, React.createElement("h2", null, "Cost and budget"), React.createElement("p", null, billingTable && billingTable.hasSplit ? "What was spent, and whether it fits the budget." : "What was spent on this project.")),
    React.createElement(NeedsAction, { table: isOwner ? billingTable : null, inboxPending, onOpen: setView, isAdditionalWorks }),
    React.createElement(CostBudget, { project, table: isOwner ? billingTable : null, finance, materialTx, inboxPending, onOpen: setView, isAdditionalWorks }),
    React.createElement(BillingBudgets, { table: isOwner ? billingTable : null, onOpen: setView, isAdditionalWorks }),
    React.createElement(KPIStrip, { project }),
    React.createElement(OtherPages, { key: projectId, table: isOwner ? billingTable : null, billing, periodCount: childMonths.length, additionalWorksCount: childFolderStats.length, additionalWorksTotal, isAdditionalWorks, laborTx: laborOnlyTx, materialTx, onOpen: setView })
  ), React.createElement(ExpenseInboxMount, { folderId: projectId, label: project && project.name || "" })), shownView === "labor" && /* @__PURE__ */ React.createElement(LaborDrill, { project, childMonths, onBack: () => setView("dashboard"), laborTx: laborOnlyTx, contracts: folderContracts, folderPayroll: contractPayroll, activeFolder, folderId: projectId, pmPaidByContractId }), shownView === "overhead" && /* @__PURE__ */ React.createElement(OverheadDrill, { key: projectId, project, childMonths, onBack: () => setView("dashboard"), overheadTx, indirectTx: overheadLaborTx, folderId: projectId, ocmPct: activeFolder ? Number(activeFolder.ocmPct) || 0 : 0, contractAmount: activeFolder ? Number(activeFolder.totalBudget) || 0 : 0, allTimeOverhead: allTimeOverheadSpent, period }), shownView === "additionalWorks" && /* @__PURE__ */ React.createElement(AdditionalWorksDrill, { project, onBack: () => setView("dashboard"), childFolders: childFolderStats, additionalWorksRaw, onOpenChild: (id) => { setProjectId(id); if (_ojt()) setRawView("material"); }, folderId: projectId, period }), shownView === "material" && /* @__PURE__ */ React.createElement(MaterialDrill, { project, childMonths, onBack: () => setView("dashboard"), materialTx, activeFolder, folderId: projectId }), shownView === "periods" && /* @__PURE__ */ React.createElement(BillingPeriodsDrill, { project, childMonths, ...allocationCosts, allocationMap: isOwner ? visibleAllocationMap : {}, allocationAdjustments: isOwner ? allocationAdjustments : [], period, finance, onBack: () => setView("dashboard") })));
}
(function() {
  const mount = document.getElementById("dacsPortalRoot");
  if (mount && !mount.__dacsMounted) {
    mount.__dacsMounted = true;
    ReactDOM.createRoot(mount).render(/* @__PURE__ */ React.createElement(PortalApp, null));
  }
})();
