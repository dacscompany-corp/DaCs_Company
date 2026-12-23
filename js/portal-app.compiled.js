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
  arrowR: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "5", y1: "12", x2: "19", y2: "12" }), /* @__PURE__ */ React.createElement("polyline", { points: "12 5 19 12 12 19" })),
  arrowL: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "19", y1: "12", x2: "5", y2: "12" }), /* @__PURE__ */ React.createElement("polyline", { points: "12 19 5 12 12 5" })),
  trendUp: /* @__PURE__ */ React.createElement("svg", { width: "11", height: "11", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.5", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("polyline", { points: "22 7 13.5 15.5 8.5 10.5 2 17" }), /* @__PURE__ */ React.createElement("polyline", { points: "16 7 22 7 22 13" })),
  plus: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2.2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "5", x2: "12", y2: "19" }), /* @__PURE__ */ React.createElement("line", { x1: "5", y1: "12", x2: "19", y2: "12" })),
  download: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }), /* @__PURE__ */ React.createElement("polyline", { points: "7 10 12 15 17 10" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "15", x2: "12", y2: "3" })),
  calendar: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "16", y1: "2", x2: "16", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "2", x2: "8", y2: "6" }), /* @__PURE__ */ React.createElement("line", { x1: "3", y1: "10", x2: "21", y2: "10" })),
  bldg: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "4", y: "2", width: "16", height: "20", rx: "2" }), /* @__PURE__ */ React.createElement("line", { x1: "9", y1: "22", x2: "9", y2: "18" }), /* @__PURE__ */ React.createElement("line", { x1: "15", y1: "22", x2: "15", y2: "18" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "7", x2: "10", y2: "7" }), /* @__PURE__ */ React.createElement("line", { x1: "14", y1: "7", x2: "16", y2: "7" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "11", x2: "10", y2: "11" }), /* @__PURE__ */ React.createElement("line", { x1: "14", y1: "11", x2: "16", y2: "11" })),
  receipt: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2H4z" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "9", x2: "16", y2: "9" }), /* @__PURE__ */ React.createElement("line", { x1: "8", y1: "13", x2: "14", y2: "13" })),
  package: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M16.5 9.4 7.55 4.24" }), /* @__PURE__ */ React.createElement("path", { d: "M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" }), /* @__PURE__ */ React.createElement("polyline", { points: "3.27 6.96 12 12.01 20.73 6.96" })),
  users: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" }), /* @__PURE__ */ React.createElement("circle", { cx: "9", cy: "7", r: "4" }), /* @__PURE__ */ React.createElement("path", { d: "M22 21v-2a4 4 0 0 0-3-3.87" }), /* @__PURE__ */ React.createElement("path", { d: "M16 3.13a4 4 0 0 1 0 7.75" })),
  doc: /* @__PURE__ */ React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" }), /* @__PURE__ */ React.createElement("polyline", { points: "14 2 14 8 20 8" })),
  chart: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("line", { x1: "18", y1: "20", x2: "18", y2: "10" }), /* @__PURE__ */ React.createElement("line", { x1: "12", y1: "20", x2: "12", y2: "4" }), /* @__PURE__ */ React.createElement("line", { x1: "6", y1: "20", x2: "6", y2: "14" })),
  hard: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("path", { d: "M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v2zM10 10V5a3 3 0 0 1 4 0v5M4 15v-3a8 8 0 0 1 16 0v3" })),
  briefcase: /* @__PURE__ */ React.createElement("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round" }, /* @__PURE__ */ React.createElement("rect", { x: "2", y: "7", width: "20", height: "14", rx: "2", ry: "2" }), /* @__PURE__ */ React.createElement("path", { d: "M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" })),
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
    return { ...built, h, spent, spentPct, remaining, periodCount, status, note, createdAt: _raw.createdAt, completedAt: _raw.completedAt };
  });
  const _fldMs = (t) => t && t.toMillis ? t.toMillis() : (t && t.seconds ? t.seconds * 1000 : 0);
  cards.sort((a, b) => _fldMs(b.createdAt) - _fldMs(a.createdAt));
  // Finished projects (migration 0064) leave the picker, the arrows and the
  // count — `liveCards` is what all three walk, so "Showing 2 of 22" is a count
  // of LIVE work. They are reached again through the "Completed" strip below the
  // panel. `cards` stays the full set: completion is a view state and must never
  // narrow anything that adds up money.
  const liveCards = _fldActive(cards);
  const doneCards = _fldFinished(cards);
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
      !c && rc("section", { className: "pcf-panel pcf-empty" }, rc("h3", null, "No project selected"), rc("p", null, "Choose a project from the selector or arrows above to view its budget, billing periods, labor and materials.")),
      c && rc("section", { className: "pcf-panel" },
        rc("div", { className: "pcf-panel-head" },
          rc("div", { className: "pcf-ph-left" },
            rc("h2", { className: "pcf-ph-title", style: { display: "flex", alignItems: "center", gap: 10 } }, c.name, _inboxCountBadge(_ibx[c.id]), rc("span", { className: "pc-help-tip tip-down", "data-tip": "This is a project folder. It holds all billing periods, labor costs, material costs, and documents for one construction project. Click 'Open Project' to manage it.", onClick: (e) => e.stopPropagation() }, "?")),
            rc("div", { className: "pcf-ph-loc" + (c.location ? "" : " muted") }, pinSvg, c.location || "No location set"),
            rc("div", null, rc("span", { className: "pcf-status-chip " + st.cls }, rc("span", { className: "pcf-dot" }), st.label))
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
      )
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
// Design: "Dashboard redesign for clarity" → 1A "One story, top to bottom".
// The overview reads as one column, each block answering the next question:
//
//   ProjectLedger  what the job is worth, what it cost, what is left
//   NeedsAction    the decisions waiting on the owner, in one place
//   CostBudget     where every peso went, and whether a budget was watching it
//   BillingBudgets the same money, billing by billing
//   FlowCards      the two modules you leave the page for
//
// No peso is printed twice. The Gross Profit banner, the four-card project
// snapshot, the Labor/Material/Overhead cost cards and the allocation rollup
// used to state the same figures in four places; they are one story now.
//
// Staff (currentUserRole === 'staff') must not see peso amounts: the ledger
// falls back to percentages, the funding line is dropped entirely, and the cost
// rows print share-of-contract only. Budgets and the Target Margin Reserve are
// owner-only — _pcAllocationSummary() returns null for everyone else — so an
// admin still sees the money without the planning envelopes.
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
  const spentPct = contract > 0 ? spent / contract * 100 : null;
  const receipts = _pcInboxTotal(inboxPending);
  // Staff never see a profit figure, so they never see the banner: they keep
  // the white row, which states the cost as a share of the contract only.
  if (staff) {
    const cells = [
      { lbl: "Actual Cost", val: spentPct == null ? "—" : spentPct.toFixed(1) + "%", note: "of contract spent", tone: "accent" },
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
// Both warnings, the receipt queue and the billing link in ONE block you can act
// on. The count keeps the old "needs action" arithmetic — receipts + months
// without a budget + unattached overhead + an unlinked BOQ — while the rows
// group them into the things you can actually do something about.
//
// Every row carries its OWN weight (`n`, how many things it stands for) and the
// headline count is the sum of them. A parallel sum drifted: a project with no
// billing periods at all listed one row under a "0 items" heading, because the
// row came from configuredCount while the count came from legacyCount.
function NeedsAction({ allocationSummary, inboxPending, onOpen }) {
  const h = React.createElement;
  if (_staff()) return null;
  const s = allocationSummary;
  const receipts = _pcInboxTotal(inboxPending);
  const unattached = s && s.unallocatedIndirect > 0 ? 1 : 0;
  const items = [];
  if (receipts) items.push({
    n: receipts,
    title: receipts + " receipt" + (receipts === 1 ? "" : "s") + " waiting in the Expense Inbox",
    note: "Encode them below so the cost lands on this project."
  });
  // A billing with no Fund Allocated yet is NOT an action item. The client pays
  // when a billing is raised and collected, so work routinely runs ahead of the
  // money: an unfunded billing is the normal state, not a lapse. Billing Budgets
  // below still reports which ones are unfunded — quietly.
  if (unattached) items.push({
    n: 1,
    title: "₱ " + peso(s.unallocatedIndirect) + " of overhead isn’t attached to any billing",
    note: "It still counts in Total spent below, but no billing’s budget covers it.",
    cta: "File it", act: () => onOpen("overhead")
  });
  // An unlinked Accomplishment Report is NOT an action item: the BOQ is a
  // report the office raises when it has one, not a connection this project
  // owes. Profit simply stays a Forecast until one exists, which the ledger
  // already says in words.
  const count = items.reduce((sum, it) => sum + it.n, 0);
  if (!items.length) return h("section", { className: "pc-needs pc-needs--ok" },
    h("span", { className: "pc-needs-ico", "aria-hidden": "true" }, "✓"),
    h("p", null, "All caught up — nothing needs you on this project right now."));
  return h("section", { className: "pc-needs", "aria-labelledby": "pc-needs-title" },
    h("div", { className: "pc-needs-head" },
      h("span", { className: "pc-needs-ico", "aria-hidden": "true" }, "!"),
      h("h3", { id: "pc-needs-title" }, "Needs action"),
      h("span", { className: "pc-needs-count" }, count + " item" + (count === 1 ? "" : "s"))),
    items.map((it, i) => h("div", { className: "pc-needs-row", key: i },
      h("div", { className: "pc-needs-txt" },
        h("div", { className: "t" }, it.title),
        h("div", { className: "n" }, it.note)),
      it.cta ? h("button", { type: "button", className: "pc-needs-cta", onClick: it.act }, it.cta) : null)));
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
// Plain-language rollup (redesign 2026-09-21). Bands and thresholds still come from
// pcAllocationStatus() — this only renames them for the reader, it never recomputes.
const PC_ALLOC_TONE = { healthy: "ok", advisory: "warn", high: "over", over: "over", unbudgeted: "none", empty: "none" };
const PC_ALLOC_SAYS = { healthy: "On track", advisory: "Getting close", high: "Almost used up", over: "Over budget", unbudgeted: "No budget set yet", empty: "No budget set yet" };
// The billing-period card's status words — plain words since the 14 Dec 2026
// redesign, the same ones the rollup above uses — but the BANDS behind them come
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
// ── Cost and budget ──────────────────────────────────────────────────
// One card: the three cost rows and the envelopes that watch them. The cost
// cards and the allocation rollup were merged here so a peso is printed once.
//
// Labor and Material share ONE envelope — the direct-cost budget is 70% of the
// month's fund by default and is never split between the two — so the budget
// reading for that pair sits on a shared strip beneath them, not repeated on
// each row. Overhead has its own (indirect) envelope and its own strip.
//
// Bands, thresholds and wording still come from pcAllocationStatus() via
// PC_ALLOC_TONE / PC_ALLOC_SAYS; this only lays them out.
function CostBudget({ project, summary, childMonths, payrollRaw, expensesRaw, overheadRaw, allocationMap, onOpen, inboxPending, finance }) {
  const h = React.createElement;
  if (!project) return null;
  const staff = _staff();
  // Budgets are owner-only planning envelopes: an admin sees the money, no
  // envelope; staff see neither the money nor the envelope.
  const owner = window.currentUserRole === "owner" && !!summary;
  const money = (v) => "₱ " + peso(v);
  const ib = inboxPending || { labor: 0, material: 0, overhead: 0 };
  const lb = project.laborBreakdown || {};
  const ob = project.overheadBreakdown || {};
  const dc = project.docCounts || { po: 0, dr: 0, si: 0, pay: 0 };
  const matCount = project.materialCount || 0;
  const docsAttached = dc.po + dc.dr + dc.si + dc.pay;
  const contract = Number(project.revenue) || 0;
  const spent = _projSpent(project);
  // Share of the contract — the same basis the cost cards used. With no contract
  // on the folder yet, fall back to share-of-spend so the bars still read as a
  // mix instead of collapsing to zero.
  const shareOf = (v) => {
    const base = contract > 0 ? contract : spent;
    return base > 0 ? v / base * 100 : 0;
  };
  const rows = [
    {
      id: "labor", title: "Labor Cost", icon: Ico.users, tone: "", bar: "#1A5C3A",
      amount: project.labor || 0, inbox: ib.labor,
      sub: "Wages and payroll for everyone on this site",
      tip: "Total wages and payroll paid to all workers on site. Includes direct labor, indirect labor, and liability costs.",
      detail: staff ? null : "Direct " + money(lb.direct || 0) + " · Liability " + money(lb.liability || 0)
    },
    {
      id: "material", title: "Material Cost", icon: Ico.package, tone: " pc-icon-amber", bar: "#8B6914",
      amount: project.material || 0, inbox: ib.material,
      sub: matCount + " purchase" + (matCount === 1 ? "" : "s") + " for this site",
      tip: "Total cost of all materials purchased for the project. Each transaction has supporting documents like PO, delivery receipt, invoice, and payment slip.",
      // Counts, not money — safe for staff to see.
      detail: docsAttached + " of " + matCount * 4 + " files attached — PO · Delivery · Invoice · Payment"
    },
    {
      id: "overhead", title: "Overhead Cost", icon: Ico.briefcase, tone: " pc-icon-purple", bar: "#6B3F8F",
      amount: project.overhead || 0, inbox: ib.overhead,
      sub: "Supervision, utilities, permits, fuel",
      tip: "Project overhead — the support people (coordinator, site supervision, procurement) plus site operating costs (utilities, fuel, rent, permits). Counted against the project's profit.",
      detail: staff ? null : "Indirect labor " + money(ob.indirectLabor || 0) + " · Operating costs " + money(ob.expenses || 0)
    }
  ];
  const row = (r) => h("div", { className: "pc-money-row", key: r.id },
    h("div", {
      className: "pc-money-row-head",
      role: "button",
      tabIndex: 0,
      title: "Open the " + r.title.toLowerCase() + " transaction history",
      onClick: () => onOpen(r.id),
      onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(r.id); } }
    },
      h("span", { className: "pc-cost-icon" + r.tone }, r.icon),
      h("span", { className: "pc-money-row-id" },
        h("span", { className: "t" }, r.title),
        h("span", { className: "s" }, r.sub)),
      // Help dot and receipt badge ride together in one cell, so the head can be
      // laid out as a grid and the dot can never break away to the figures line.
      h("span", { className: "pc-money-row-meta" },
        h("span", { className: "pc-help-tip", "data-tip": r.tip, onClick: (e) => e.stopPropagation() }, "?"),
        _flowInboxBadge(r.inbox)),
      h("span", { className: "pc-money-figs" },
        staff ? null : h("span", null,
          h("span", { className: "lbl" }, "Spent"),
          h("span", { className: "val" }, money(r.amount))),
        h("span", { className: "pc-alloc-fig-end" },
          h("span", { className: "lbl" }, "Share of contract"),
          h("span", { className: "val" }, contract > 0 ? shareOf(r.amount).toFixed(1) + "%" : "—"))),
      h("span", { className: "pc-money-open", "aria-hidden": "true" }, Ico.arrowR)),
    h("div", { className: "pc-money-bar" },
      h("div", { className: "pc-money-bar-fill", style: { width: Math.min(shareOf(r.amount), 100) + "%", background: r.bar } })),
    r.detail ? h("div", { className: "pc-money-detail" }, r.detail) : null);
  // One envelope strip. `spentAmt` is the PROJECT total for the rows it covers,
  // so the strip, the rows above it and Total spent can never disagree.
  const envelope = (key, label, note, spentAmt, budget) => {
    const st = pcAllocationStatus(spentAmt, budget);
    const tone = PC_ALLOC_TONE[st.key] || "none";
    // The strip is an ALARM, not a permanent readout (2026-09-24): a budget that
    // still has room says nothing the rows above it do not already say, so the
    // strip only appears once the status turns red — tone "over", i.e. the
    // "high" (>=90%) and "over" (>100%) bands of pcAllocationStatus(). Green and
    // amber stay hidden. Bands are still read from there, never re-thresholded.
    if (tone !== "over") return null;
    const over = budget > 0 && spentAmt > budget;
    return h("div", { className: "pc-money-budget", key },
      h("span", { className: "pc-money-budget-id" },
        h("span", { className: "lbl" }, label),
        h("span", { className: "note" }, note)),
      h("span", { className: "pc-alloc-status pc-alloc-status--" + tone }, PC_ALLOC_SAYS[st.key] || ""),
      h("span", { className: "pc-money-budget-figs" },
        h("span", null,
          h("span", { className: "lbl" }, "Budget"),
          h("span", { className: "val" }, budget > 0 ? money(budget) : "—")),
        h("span", { className: "pc-alloc-fig-end" },
          h("span", { className: "lbl" }, over ? "Over by" : "Left"),
          h("span", { className: "val pc-alloc-val--" + tone }, budget > 0 ? money(Math.abs(budget - spentAmt)) : "—"))),
      h("span", { className: "pc-alloc-bar" },
        h("span", { className: "pc-alloc-bar-fill pc-alloc-bar--" + tone, style: { width: st.pct == null ? "0%" : Math.min(st.pct, 100).toFixed(1) + "%" } })),
      h("span", { className: "pc-alloc-used pc-alloc-val--" + tone }, st.pct == null ? "" : Math.round(st.pct) + "% used"));
  };
  const configured = owner ? Number(summary.configuredCount) || 0 : 0;
  const missing = owner ? Number(summary.legacyCount) || 0 : 0;
  const chip = missing === 0 && configured > 0
    ? (configured === 1 ? "The one billing has a split" : "All " + configured + " billings have a split")
    : missing ? missing + " billing" + (missing === 1 ? "" : "s") + " with no split yet" : "No billing has a split yet";
  const reserve = owner ? summary.targetMarginReserve : 0;
  const variance = owner ? summary.targetMarginVariance : null;
  // The reserve is compared only with a CURRENT BOQ-based estimate, and only on
  // All Time (the estimate is cumulative). A draft or stale BOQ shows its
  // warnings instead of a comparison.
  const fBoq = finance ? finance.profit.boq : null;
  const allTimeView = !finance || finance.allTime;
  const pBasis = owner ? summary.profitBasis || "none" : "none";
  const compared = owner && allTimeView && pBasis === "current" ? variance : null;
  const estimateVal = !owner ? ""
    : !fBoq ? (pBasis === "none" ? PF_LABELS.noBoqProgress : money(summary.actualProfit))
    : !fBoq.available ? PF_LABELS.noBoqProgress
    : fBoq.profitCents == null ? PF_LABELS.allTimeOnly : pfPeso(fBoq.profitCents);
  const estimateBadges = owner && pBasis === "unconfirmed" ? summary.boqBadges || [] : [];
  const compareText = !allTimeView ? PF_LABELS.allTimeOnly
    : pBasis === "current" ? (variance == null ? "No target yet" : money(Math.abs(variance)))
    : pBasis === "unconfirmed" ? "No comparison — BOQ is draft or stale" : "No comparison yet";
  const stack = [["pc-alloc-seg--green", project.labor || 0], ["pc-alloc-seg--amber", project.material || 0], ["pc-alloc-seg--violet", project.overhead || 0]];
  // Each group is its OWN block with air around it (design 1A, 2026-09-22): the
  // gap is what tells the reader that Labor and Material answer to one budget
  // and Overhead answers to another. The header names the group, so the shared
  // envelope strip underneath a pair of rows has something to belong to.
  //
  // The note is owner-only in substance: an admin sees the grouping (direct vs
  // indirect is an accounting fact) but never a word about an envelope.
  const groupHead = (tone, label, note) => h("div", { className: "pc-money-group-head" },
    h("span", { className: "pc-alloc-dot pc-alloc-dot--" + tone }),
    h("span", { className: "pc-money-group-name" }, label),
    h("span", { className: "pc-money-group-note" }, note));
  return h(React.Fragment, null,
    h("section", { className: "pc-money-stack" },
      h("div", { className: "pc-money-stack-head" },
        h("div", { className: "pc-alloc-headings" },
          h("div", { className: "pc-alloc-eyebrow" }, "Cost and budget"),
          h("h3", { className: "pc-alloc-title" }, owner
            ? "What was spent, and whether it fits the budget"
            : "What was spent on this project")),
        owner ? h("span", { className: "pc-alloc-chip " + (missing === 0 && configured > 0 ? "pc-alloc-chip--ok" : "pc-alloc-chip--none") }, chip) : null),
      // The two envelopes side by side — direct on the left, indirect on the
      // right — so the pair of budgets reads as one comparison instead of a
      // scroll. Each card still owns its own rows and its own strip.
      h("div", { className: "pc-money-pair" },
        h("div", { className: "pc-money-group-card" },
          groupHead("green", "Direct costs", owner
            ? "Labor and materials share one budget"
            : "Spent straight on the job"),
          // Labor and Material sit side by side, split by one hairline: the pair
          // shares a single direct-cost envelope, so showing them as two halves of
          // one strip says that before the budget strip underneath repeats it.
          h("div", { className: "pc-money-split" }, row(rows[0]), row(rows[1])),
          owner ? envelope("direct", "One budget covers Labor and Material",
            "The direct-cost envelope is never split between the two",
            (project.labor || 0) + (project.material || 0), summary.directBudget) : null),
        h("div", { className: "pc-money-group-card" },
          groupHead("violet", "Indirect costs", owner
            ? "Running the site — its own separate budget"
            : "Running the site"),
          row(rows[2]),
          owner ? envelope("indirect", "Budget for Overhead Cost",
            "The indirect-cost envelope for site overhead",
            project.overhead || 0, summary.indirectBudget) : null)),
      // The plan and the outcome, one beside the other: the reserve the job is
      // meant to earn on the left, what it has actually spent on the right, so
      // the pair reads as one comparison instead of two stacked strips. With no
      // reserve to show (a non-owner) Total spent keeps the full row.
      h("div", { className: "pc-money-foot" + (owner ? "" : " pc-money-foot--solo") },
        // Planning, never revenue: the reserve is what the job is MEANT to earn,
        // and it is never labelled "Profit" on its own.
        owner ? h("div", { className: "pc-money-group-card pc-alloc-reserve" },
          h("div", { className: "pc-alloc-group-head" },
            h("span", { className: "pc-alloc-dot pc-alloc-dot--violet" }),
            h("span", { className: "pc-alloc-group-id" },
              h("span", { className: "pc-alloc-group-name" }, "Target Margin Reserve"),
              h("span", { className: "pc-alloc-group-note" }, "Never spent — this is what the job is planned to earn")),
            h("span", { className: "pc-alloc-figs" },
              h("span", null,
                h("span", { className: "lbl" }, PF_LABELS.boqEstimate),
                h("span", { className: "val" }, estimateVal),
                estimateBadges.length ? h("span", { className: "pc-ledger-badges" }, estimateBadges.map((b) =>
                  h("span", { key: b, className: "pc-ledger-badge" }, "⚠ " + b))) : null),
              h("span", null,
                h("span", { className: "lbl" }, "Target margin reserve"),
                h("span", { className: "val" }, reserve > 0 ? money(reserve) : "—")),
              h("span", { className: "pc-alloc-fig-end" },
                h("span", { className: "lbl" }, compared == null ? "" : compared >= 0 ? "Ahead of plan" : "Short of plan"),
                h("span", { className: "val pc-alloc-val--" + (compared == null ? "none" : compared >= 0 ? "ok" : "over") },
                  compareText))))) : null,
        h("div", { className: "pc-money-group-card" },
          h("div", { className: "pc-alloc-total" },
            h("span", { className: "pc-alloc-total-lbl" }, "Total spent"),
            staff ? null : h("span", { className: "pc-alloc-total-amt" }, money(spent)),
            h("span", { className: "pc-alloc-stack" }, stack.map(([cls, v], i) =>
              h("span", { key: i, className: "pc-alloc-seg " + cls, style: { width: Math.min(shareOf(v), 100) + "%" } }))),
            h("span", { className: "pc-alloc-total-cap" }, contract > 0
              ? shareOf(spent).toFixed(1) + "% of " + (staff ? "the contract" : money(contract) + " contract")
              : "No contract value set"))))),
    owner ? h(BillingBudgets, { childMonths, payrollRaw, expensesRaw, overheadRaw, allocationMap, onOpen }) : null);
}
// The same money, billing by billing — NOT month by month: the client pays on the
// billing's schedule, so each row is named by the billing it is (Downpayment,
// Progress Billing #2, Final Payment) with the month it was raised underneath.
// Owner-only: every column here is a planning envelope. A cover/president period
// has no allocation and is left out.
function BillingBudgets({ childMonths, payrollRaw, expensesRaw, overheadRaw, allocationMap, onOpen }) {
  const h = React.createElement;
  const money = (v) => "₱ " + peso(v);
  const months = (childMonths || []).filter((m) => m.fundingType !== "president").map((m) => {
    const actual = _pcActualsForPeriod(m, payrollRaw || [], expensesRaw || [], overheadRaw || []);
    const snap = (allocationMap || {})[m.id];
    const budget = Number(m.monthlyBudget) || 0;
    const view = pcPeriodAllocationView(budget, snap, actual.directActual, actual.indirectActual);
    const spent = actual.directActual + actual.indirectActual;
    const st = pcAllocationStatus(spent, view ? view.spendableBudget : 0);
    return {
      id: m.id, name: _pcBillingName(m), when: _pcBillingWhen(m),
      // A period with no snapshot reads "Not set up" — never back-filled with
      // the defaults, because nobody chose them.
      policy: snap ? [snap.directPct, snap.indirectPct, snap.targetMarginPct].map((n) => Number(n)).join(" / ") : "Not set up",
      // The Target Margin Reserve is NOT spendable, so `st.pct` is measured
      // against spendableBudget — print that same figure, or the row reads
      // "₱100,000 budget, ₱90,000 spent, 100% used" and contradicts itself.
      configured: !!snap, budget: view ? money(view.spendableBudget) : "—", spent: money(spent),
      tone: PC_ALLOC_TONE[st.key] || "none",
      barW: st.pct == null ? "100%" : Math.min(st.pct, 100).toFixed(1) + "%",
      usage: st.pct == null ? "No budget" : Math.round(st.pct) + "%"
    };
  });
  if (!months.length || !months.some((p) => p.configured)) return null;
  return h("section", { className: "pc-alloc-card pc-months-card" },
    h("div", { className: "pc-alloc-head" },
      h("div", { className: "pc-alloc-headings" },
        h("div", { className: "pc-alloc-eyebrow" }, "Billing by billing"),
        h("h3", { className: "pc-alloc-title" }, "Billing Budgets")),
      h("button", { type: "button", className: "pc-months-cta", onClick: () => onOpen("periods") }, "Manage Periods")),
    h("div", { className: "pc-alloc-periods" },
      h("table", { className: "pc-alloc-table" },
        h("caption", { className: "visually-hidden" }, "Budget and spending by billing"),
        h("thead", null, h("tr", null,
          h("th", { scope: "col" }, "Billing"),
          h("th", { scope: "col" }, "Split"),
          h("th", { scope: "col", className: "num" }, "Budget to spend"),
          h("th", { scope: "col", className: "num" }, "Spent"),
          h("th", { scope: "col" }, "Used"))),
        h("tbody", null, months.map((p) => h("tr", { key: p.id },
          h("th", { scope: "row", className: "pc-alloc-pname" }, p.name,
            p.when ? h("span", { className: "pc-alloc-pwhen" }, p.when) : null),
          h("td", null, h("span", { className: "pc-alloc-policy" + (p.configured ? "" : " is-unset") }, p.policy)),
          h("td", { className: "num" }, p.budget),
          h("td", { className: "num strong" }, p.spent),
          h("td", null, h("span", { className: "pc-alloc-pused" },
            h("span", { className: "pc-alloc-bar" },
              h("span", { className: "pc-alloc-bar-fill pc-alloc-bar--" + p.tone, style: { width: p.barW } })),
            h("span", { className: "pc-alloc-val--" + p.tone }, p.usage)))))))));
}
// ── Module rows ──────────────────────────────────────────────────────
// The two modules you leave the overview for. The Labor / Material / Overhead
// cost cards that used to sit above these moved into CostBudget, so the same
// pesos are no longer printed in two places.
function FlowCards({ onOpen, periodCount, additionalWorksTotal, additionalWorksCount, isAdditionalWorks }) {
  const staff = _staff();
  return /* @__PURE__ */ React.createElement(
    "section",
    { className: "pc-wide-row" },
    isAdditionalWorks ? null : /* @__PURE__ */ React.createElement(
      "div",
      { className: "pc-wide-card" },
      /* @__PURE__ */ React.createElement("div", { className: "pc-cost-icon pc-icon-blue" }, Ico.calendar),
      /* @__PURE__ */ React.createElement("span", { className: "pc-wide-title" }, "Billing Periods"),
      /* @__PURE__ */ React.createElement("span", { className: "pc-help-tip", "data-tip": "A billing period is one billing to the client — Mobilization, Downpayment, a numbered Progress Billing, or the Final Payment. It is raised and collected on the billing’s own schedule, not monthly. Each one holds the fund actually received and tracks what was spent against it." }, "?"),
      /* @__PURE__ */ React.createElement("span", { className: "pc-wide-val" }, periodCount, " period", periodCount === 1 ? "" : "s"),
      /* @__PURE__ */ React.createElement("button", { type: "button", className: "pc-wide-cta pc-wide-cta--soft", onClick: () => onOpen("periods") }, "Manage Periods", Ico.arrowR)
    ),
    /* @__PURE__ */ React.createElement(
      "div",
      { className: "pc-wide-card" },
      /* @__PURE__ */ React.createElement("div", { className: "pc-cost-icon pc-icon-teal" }, Ico.hard),
      /* @__PURE__ */ React.createElement("span", { className: "pc-wide-title" }, "Additional Works"),
      /* @__PURE__ */ React.createElement("span", { className: "pc-help-tip", "data-tip": "Extra scope added to this project after the original contract (contract extensions / change orders). Record each Additional Works BOQ here." }, "?"),
      /* @__PURE__ */ React.createElement("span", { className: "pc-wide-val" }, staff ? (additionalWorksCount || 0) + " entr" + ((additionalWorksCount || 0) === 1 ? "y" : "ies") : "₱ " + peso(additionalWorksTotal || 0)),
      /* @__PURE__ */ React.createElement("button", { type: "button", className: "pc-wide-cta", onClick: () => onOpen("additionalWorks") }, "Manage", Ico.arrowR)
    )
  );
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
function RecentEntries({ onOpen, laborTx, materialTx }) {
  const [tab, setTab] = React.useState("all");
  const [feedOpen, setFeedOpen] = React.useState(false);
  // A material split across billing periods is one entry (expense-split-rows.js).
  const materialRows = typeof window.expGroupSplitRows === "function" ? window.expGroupSplitRows(materialTx, "name") : materialTx;
  const items = [
    ...laborTx.map((t) => ({ ...t, kind: "labor" })),
    ...materialRows.map((t) => ({ ...t, kind: "material" }))
  ].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const filtered = (tab === "all" ? items : items.filter((i) => i.kind === tab)).slice(0, 10);
  const tabs = [
    ["all", "All", items.length],
    ["labor", "Labor", laborTx.length],
    ["material", "Material", materialRows.length]
  ];
  return /* @__PURE__ */ React.createElement("section", { className: "pc-card", style: feedOpen ? void 0 : { paddingTop: 14, paddingBottom: 14 } }, /* @__PURE__ */ React.createElement("div", { className: "pc-card-head", style: feedOpen ? void 0 : { marginBottom: 0 } }, /* @__PURE__ */ React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } }, React.createElement("h3", null, "Recent Entries"), React.createElement("span", { className: "pc-help-tip", "data-tip": "A live feed of the latest labor and material transactions recorded in this project. Use the tabs to filter by All, Labor, or Material entries.", onClick: (e) => e.stopPropagation() }, "?"), React.createElement("span", { className: "pc-flow-expand", role: "button", "aria-label": feedOpen ? "Collapse recent entries" : "Expand recent entries", onClick: (e) => { e.stopPropagation(); setFeedOpen((o) => !o); }, style: { cursor: "pointer", display: "inline-flex", alignItems: "center", color: "var(--brand-green)", transition: "transform .15s ease", transform: feedOpen ? "rotate(180deg)" : "rotate(0deg)" } }, React.createElement("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" }, React.createElement("polyline", { points: "6 9 12 15 18 9" })))), /* @__PURE__ */ React.createElement("div", { className: "panel-tabs", style: { padding: 3, background: "var(--brand-surface-2)", borderRadius: 8, display: "flex", gap: 2 } }, tabs.map(([k, l, count]) => /* @__PURE__ */ React.createElement(
    "button",
    {
      key: k,
      onClick: () => setTab(k),
      style: {
        padding: "5px 12px",
        fontSize: 11.5,
        fontWeight: 600,
        borderRadius: 6,
        border: 0,
        cursor: "pointer",
        background: tab === k ? "#fff" : "transparent",
        color: tab === k ? "var(--text-primary)" : "var(--text-light)",
        boxShadow: tab === k ? "var(--shadow-sm)" : "none",
        letterSpacing: "0.04em"
      }
    },
    l,
    " \xB7 ",
    count
  )))), feedOpen && /* @__PURE__ */ React.createElement("div", { className: "pc-feed" }, filtered.length === 0 && /* @__PURE__ */ React.createElement("div", { className: "pc-feed-empty" }, "No entries in this period."), filtered.map((t, i) => {
    const tagClass = t.kind === "labor" ? "pc-tag-labor" : "pc-tag-material";
    const tagLabel = t.kind === "labor" ? "Labor" : "Material";
    const name = t.name;
    const sub = t.kind === "labor" ? t.role : t.supplier;
    return /* @__PURE__ */ React.createElement("div", { key: t.kind + "-" + (t.id || i), className: "pc-feed-row", onClick: () => onOpen(t.kind) }, /* @__PURE__ */ React.createElement("div", { className: "pc-feed-date" }, fmtDate(t.date)), /* @__PURE__ */ React.createElement("span", { className: "pc-feed-tag " + tagClass }, /* @__PURE__ */ React.createElement("span", { className: "pc-feed-tag-dot" }), tagLabel), /* @__PURE__ */ React.createElement("div", null, /* @__PURE__ */ React.createElement("div", { className: "pc-feed-desc-name" }, name || "\u2014"), sub && /* @__PURE__ */ React.createElement("div", { className: "pc-feed-desc-sub" }, sub)), !_staff() && /* @__PURE__ */ React.createElement("div", { className: "pc-feed-amt" }, "\u20B1 ", peso(t.amount)));
  })));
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
async function openAddEntry(kind, childMonths, folder) {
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
function OverheadDrill({ project, onBack, overheadTx, indirectTx, folderId, childMonths, ocmPct, contractAmount, allTimeOverhead }) {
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
  // Search box and date range over Expense Records — display filters only, the same
  // pair the Materials list has. The cards above (Total Overhead, entries, average),
  // the allowance panel and Spent never move; the records and By Category follow them.
  const [searchQuery, setSearchQuery] = React.useState("");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");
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
  const OVHD_PALETTE = ["#157a52", "#c8a45a", "#7f9cb0", "#9fb98a", "#b0907f", "#8a7fb0", "#5e9d80", "#c0564a"];
  const catColor = (name) => { let n = 0; const x = String(name || ""); for (let i = 0; i < x.length; i++) n = (n * 31 + x.charCodeAt(i)) >>> 0; return OVHD_PALETTE[n % OVHD_PALETTE.length]; };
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
  const indirectTotal = indirectRows.reduce((s2, x) => s2 + x.amount, 0);
  const expenseTotal = overheadTx.reduce((s2, x) => s2 + (Number(x.amount) || 0), 0);
  const total = indirectTotal + expenseTotal;
  const count = allTx.length;
  const avg = count ? total / count : 0;
  // What Expense Records shows after the search box and the date range.
  const filterOn = !!(searchQuery.trim() || dateFrom || dateTo);
  const shownTx = (() => {
    let result = allTx;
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
      // The words on the row: category, description, billing period and the Payroll tag.
      result = result.filter((x) => [x.category, x.description, periodName(x), x.fromPayroll ? "payroll" : ""]
        .some((s) => String(s || "").toLowerCase().includes(q)) || amountMatches(x));
    }
    if (dateFrom || dateTo) {
      // Picked backwards (To before From)? Read it as the same range. Both row kinds
      // carry the day as YYYY-MM-DD already, so the key is the Date column itself.
      const [lo, hi] = dateFrom && dateTo && dateFrom > dateTo ? [dateTo, dateFrom] : [dateFrom, dateTo];
      result = result.filter((x) => {
        const k = String(x.date || "").slice(0, 10);
        return !!k && (!lo || k >= lo) && (!hi || k <= hi);
      });
    }
    return result;
  })();
  const shownTotal = shownTx.reduce((s2, x) => s2 + (Number(x.amount) || 0), 0);
  // By Category follows the list; with a filter on, its percentages are of what is shown.
  const catBase = filterOn ? shownTotal : total;
  const catShare = (amount) => catBase > 0 ? (amount / catBase * 100).toFixed(1) + "%" : "—";
  const byCat = (() => { const m = {}; shownTx.forEach((x) => { const c = x.category || "Uncategorized"; m[c] = (m[c] || 0) + (Number(x.amount) || 0); }); return Object.keys(m).map((c) => ({ cat: c, amt: m[c] })).sort((p, q) => q.amt - p.amt); })();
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
  const _rowBtn = { border: 0, background: "#f1efea", color: "#57534e", borderRadius: 8, padding: "6px 9px", cursor: "pointer", marginRight: 6 };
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

  const card = (label, value, accent) => h("div", { className: "drill-stat" },
    h("div", { className: "lbl" }, label),
    h("div", { className: "val" + (accent ? " total" : "") }, value));

  const share = (amount) => total > 0 ? (amount / total * 100).toFixed(1) + "%" : "—";
  const kpis = _staff() ? h("div", { className: "drill-stats" },
    card("Overhead · of contract", contractAmount > 0 ? (total / contractAmount * 100).toFixed(1) + "%" : "—", true),
    card("Indirect Labor · share", share(indirectTotal)),
    card("Operating Costs · share", share(expenseTotal)),
    card("Total Entries", count)) : h("div", { className: "drill-stats" },
    card("Total Overhead", "\u20B1 " + peso(total), true),
    card("Indirect Labor", "\u20B1 " + peso(indirectTotal)),
    card("Operating Costs", "\u20B1 " + peso(expenseTotal)),
    card("Total Entries", count),
    card("Average Per Entry", "\u20B1 " + peso(avg)));

  // \u2500\u2500 OCM allowance: what you PRICED vs what you've SPENT (all-time) \u2500\u2500
  const ocm = _ocmStatus(contractAmount, ocmPct, allTimeOverhead);
  const setOcmPct = async () => {
    const v = prompt(
      "Site overhead allowance as a % of the contract \u2014 the overhead priced into the BOQ (often called OCM, typically 8\u201312%). Enter 0 to remove.",
      ocmPct || ""
    );
    if (v === null) return;
    const n = parseFloat(String(v).replace(/,/g, ""));
    if (isNaN(n) || n < 0 || n > 100) { alert("Enter a percentage between 0 and 100."); return; }
    try {
      await db.collection("folders").doc(folderId).update({ ocmPct: n });
    } catch (err) { alert("Save failed (is migration 0030 applied?): " + (err.message || err)); }
  };
  const _ocmBtn = (label) => h("button", { onClick: setOcmPct, style: { border: "1px solid #e5e7eb", background: "#fff", borderRadius: 8, padding: "7px 13px", cursor: "pointer", font: "600 12px 'IBM Plex Sans'", color: "#157a52", whiteSpace: "nowrap", flex: "none" } }, label);
  const _ocmFig = (lbl, val, sub, color) => h("div", { style: { minWidth: 150 } },
    h("div", { style: { font: "600 10.5px 'IBM Plex Sans'", letterSpacing: ".06em", textTransform: "uppercase", color: "var(--text-light)", marginBottom: 4 } }, lbl),
    h("div", { style: { font: "700 17px 'IBM Plex Sans'", color: color || "var(--ink)" } }, val),
    sub ? h("div", { style: { font: "400 11px 'IBM Plex Sans'", color: "var(--text-light)", marginTop: 2 } }, sub) : null);
  const ocmPanel = _staff() ? null : h("div", { style: { border: "1px solid " + (ocm && ocm.over ? "#f3c1bb" : "#e7e6e2"), borderRadius: 14, background: ocm && ocm.over ? "#fdf6f5" : "#fff", padding: "16px 20px", marginBottom: 14 } },
    h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" } },
      h("div", { style: { font: "600 13px 'IBM Plex Sans'" } }, "Site overhead allowance ",
        h("span", { className: "pc-help-tip", "data-tip": "The site overhead priced into this contract (often called OCM) versus what has actually been spent. This comparison is all-time and is not changed by the period filter.", onClick: (e2) => e2.stopPropagation() }, "?")),
      _ocmBtn(ocm ? "Edit %" : "Set allowance %")),
    !ocm
      ? h("div", { style: { font: "400 12.5px 'IBM Plex Sans'", color: "var(--text-light)", marginTop: 8 } },
          "No allowance set. Enter the site overhead percentage priced into this contract to see whether spending stays inside what the client is already paying for.")
      : h(React.Fragment, null,
          h("div", { style: { display: "flex", gap: 26, flexWrap: "wrap", marginTop: 12 } },
            _ocmFig("Priced Allowance", "\u20B1 " + peso(ocm.allowance), ocm.pct + "% of \u20B1 " + peso(contractAmount) + " contract"),
            _ocmFig("Overhead Spent \u00B7 All-Time", "\u20B1 " + peso(ocm.spent), ocm.usedPct.toFixed(1) + "% of allowance used"),
            ocm.over
              ? _ocmFig("Over Allowance", "\u20B1 " + peso(ocm.spent - ocm.allowance), "eating margin you never priced", "#c0392b")
              : _ocmFig("Allowance Remaining", "\u20B1 " + peso(ocm.remaining), "before overhead exceeds what was priced", "#157a52")),
          h("div", { style: { height: 8, background: "#f0efec", borderRadius: 99, overflow: "hidden", marginTop: 14 } },
            h("div", { style: { width: Math.min(ocm.usedPct, 100) + "%", height: "100%", borderRadius: 99, background: ocm.over ? "#c0392b" : ocm.usedPct > 85 ? "#A86B00" : "#157a52" } })),
          h("div", { style: { font: "400 10.5px 'IBM Plex Sans'", color: "var(--text-light)", marginTop: 5 } },
            ocm.over ? "OVER \u2014 actual overhead has exceeded the priced allowance." : ocm.usedPct > 85 ? "Approaching the priced allowance." : "Within the priced allowance.")));

  const byCatRows = byCat.length
    ? byCat.map((r, i) => {
        const pct = catBase > 0 ? (r.amt / catBase) * 100 : 0;
        const col = catColor(r.cat);
        return h("div", { key: i, style: { marginBottom: 13 } },
          h("div", { style: { display: "flex", justifyContent: "space-between", marginBottom: 6 } },
            h("span", { style: { font: "500 12.5px 'IBM Plex Sans'", display: "inline-flex", alignItems: "center", gap: 8 } },
              h("span", { style: { width: 10, height: 10, borderRadius: 3, background: col } }), esc(r.cat)),
            h("span", { style: { font: "600 12.5px 'IBM Plex Sans'" } }, _staff() ? catShare(r.amt) : "\u20B1 " + peso(r.amt))),
          h("div", { style: { height: 7, background: "#f0efec", borderRadius: 99, overflow: "hidden" } },
            h("div", { style: { width: pct + "%", height: "100%", background: col, borderRadius: 99 } })),
          h("div", { style: { font: "400 10.5px 'IBM Plex Sans'", color: "var(--text-light)", marginTop: 4 } }, pct.toFixed(1) + (filterOn ? "% of shown" : "% of total")));
      })
    : [h("div", { key: "none", style: { color: "var(--text-light)", font: "400 13px 'IBM Plex Sans'", padding: "10px 0" } }, filterOn && count ? "Nothing matches the search or dates." : "No expenses yet.")];

  // With a filter on, a line under the title says what the panel now covers \u2014 the
  // pesos for owner accounts, the entry count only for staff.
  const byCatPanel = h("div", { style: { width: 320, flex: "none", border: "1px solid #e7e6e2", borderRadius: 14, background: "#fff", padding: "18px 20px" } },
    h("div", { style: { font: "600 14px 'IBM Plex Sans'", marginBottom: filterOn ? 4 : 14 } }, "By Category"),
    filterOn ? h("div", { style: { font: "400 11.5px 'IBM Plex Sans'", color: "var(--text-light)", marginBottom: 14 } },
      "Shown: " + shownTx.length + " of " + count + (count === 1 ? " entry" : " entries") + (_staff() ? "" : " \xB7 \u20B1 " + peso(shownTotal))) : null,
    byCatRows);

  const headerRow = h("tr", { style: { background: "#faf9f7", color: "var(--text-light)", textAlign: "left" } },
    ["Date", "Billing Period", "Category", "Description", _staff() ? "Share of overhead" : "Amount", ""].map((t, i) => h("th", { key: i, style: { padding: "10px 16px", font: "600 10.5px 'IBM Plex Sans'", letterSpacing: ".06em", textTransform: "uppercase" } }, t)));

  const bodyRows = shownTx.length
    ? shownTx.map((x) => h("tr", { key: x.id, style: { borderTop: "1px solid #f0efec" } },
        h("td", { style: { padding: "12px 16px", color: "#6b7280" } }, x.date || "\u2014"),
        h("td", { style: { padding: "12px 16px", color: "#6b7280" } }, periodName(x)),
        h("td", { style: { padding: "12px 16px" } }, h("span", { style: { display: "inline-flex", alignItems: "center", gap: 7 } },
          h("span", { style: { width: 9, height: 9, borderRadius: 3, background: catColor(x.category) } }), esc(x.category),
          x.fromPayroll ? h("span", { title: "Recorded in Payroll as Overhead / Indirect Labor", style: { font: "600 9.5px 'IBM Plex Sans'", letterSpacing: ".05em", textTransform: "uppercase", color: "#7f9cb0", border: "1px solid #dbe3e9", borderRadius: 5, padding: "1px 5px" } }, "Payroll") : null)),
        h("td", { style: { padding: "12px 16px", color: "#6b7280" } }, x.description ? esc(x.description) : "\u2014",
          x.pettyCashBy ? h("span", { className: "lc2-mile lc2-petty", title: "Paid from a staff buyer's petty cash", style: { marginLeft: 6 } }, _pcTag(x.pettyCashBy)) : null),
        h("td", { style: { padding: "12px 16px", fontWeight: 600 } }, _staff() ? share(x.amount) : "\u20B1 " + peso(x.amount)),
        h("td", { style: { padding: "12px 16px", textAlign: "right", whiteSpace: "nowrap" } },
          // One photo opens as before; several open the receipt viewer (0123).
          _staff() || x.fromPayroll ? null : ovhdReceiptsOf(x).length > 1 ? h("button", {
            type: "button", title: "View " + ovhdReceiptsOf(x).length + " receipts",
            onClick: (ev) => { const list = ovhdReceiptsOf(x); if (window.OverheadReceipts) window.OverheadReceipts.open(list, "Receipts — " + (x.category || "Overhead"), ev.currentTarget); else window.open(list[0], "_blank"); },
            style: { display: "inline-flex", alignItems: "center", gap: 5, marginRight: 6, padding: "6px 9px", borderRadius: 8, border: 0, background: "#eef6f1", color: "var(--brand-green)", cursor: "pointer", font: "600 11.5px 'IBM Plex Sans'" }
          }, "Receipts \xB7 " + ovhdReceiptsOf(x).length) : ovhdReceiptsOf(x).length ? h("a", {
            href: ovhdReceiptsOf(x)[0], target: "_blank", rel: "noopener noreferrer", title: "View receipt",
            style: { display: "inline-flex", alignItems: "center", gap: 5, marginRight: 6, padding: "6px 9px", borderRadius: 8, background: "#eef6f1", color: "var(--brand-green)", textDecoration: "none", font: "600 11.5px 'IBM Plex Sans'" }
          }, "Receipt") : null,
          _staff() ? null : (x.fromPayroll
            // Payroll rows carry a worker, a labour type and a statutory burden
            // this form knows nothing about — hand them to the payroll editor
            // rather than half-editing them here.
            ? h("button", { onClick: () => editPayrollRow(x.id), title: "Edit in Payroll", style: _rowBtn }, Ico.pencil)
            : h("button", { onClick: () => openEdit(x), title: "Edit", style: _rowBtn }, Ico.pencil)),
          (_staff() || x.fromPayroll) ? null : h("button", { onClick: () => delEntry(x.id), title: "Delete", style: { border: 0, background: "#fdecea", color: "#c0564a", borderRadius: 8, padding: "6px 9px", cursor: "pointer" } }, Ico.trash))))
    : [h("tr", { key: "empty" }, h("td", { colSpan: 6, style: { padding: "28px 16px", textAlign: "center", color: "var(--text-light)" } }, count ? "No entries match the current search or dates." : "No overhead recorded for this project yet."))];

  // Search box + date range, styled like the Materials list's toolbar.
  const datesOn = !!(dateFrom || dateTo);
  const dateInput = (value, onChange, label, bound) => h("input", { type: "date", value, ...bound, onChange: (e) => onChange(e.target.value), "aria-label": label,
    style: { border: "none", outline: "none", background: "transparent", fontSize: 12.5, fontFamily: "inherit", color: "var(--ink-2)", padding: "4px 0", width: 122 } });
  const recordsToolbar = h("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "0 20px 14px" } },
    h("div", { style: { position: "relative", flex: "1 1 220px", minWidth: 200, maxWidth: 380 } },
      h("input", { type: "text", value: searchQuery, onChange: (e) => setSearchQuery(e.target.value), "aria-label": "Search overhead expenses",
        placeholder: _staff() ? "Search category, description or billing period…" : "Search category, description or amount…",
        style: { width: "100%", padding: "8px 12px 8px 32px", border: "1.5px solid #e5e7eb", borderRadius: 8, fontSize: 13, outline: "none", boxSizing: "border-box", fontFamily: "inherit" } }),
      h("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "#9ca3af", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", style: { position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" } },
        h("circle", { cx: "11", cy: "11", r: "8" }), h("path", { d: "m21 21-4.3-4.3" }))),
    h("div", { title: "Show only entries dated in this range", style: { display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 6px 3px 10px", border: "1.5px solid " + (datesOn ? "#1A5C3A" : "#e5e7eb"), borderRadius: 8, background: "#fff" } },
      h("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", stroke: datesOn ? "#1A5C3A" : "#9ca3af", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", style: { flex: "none" } },
        h("rect", { x: "3", y: "4", width: "18", height: "18", rx: "2", ry: "2" }), h("line", { x1: "16", y1: "2", x2: "16", y2: "6" }), h("line", { x1: "8", y1: "2", x2: "8", y2: "6" }), h("line", { x1: "3", y1: "10", x2: "21", y2: "10" })),
      dateInput(dateFrom, setDateFrom, "From date", { max: dateTo || undefined }),
      h("span", { style: { fontSize: 12, color: "#9ca3af" } }, "to"),
      dateInput(dateTo, setDateTo, "To date", { min: dateFrom || undefined }),
      datesOn ? h("button", { type: "button", title: "Clear the date filter", "aria-label": "Clear the date filter", onClick: () => { setDateFrom(""); setDateTo(""); },
        style: { border: "none", background: "#f3f4f6", color: "#6b7280", borderRadius: 99, width: 20, height: 20, lineHeight: "20px", padding: 0, fontSize: 13, cursor: "pointer", flex: "none" } }, "\xD7") : null),
    h("span", { style: { marginLeft: "auto", fontSize: 11.5, color: "var(--ink-3)" } }, shownTx.length, " of ", count));

  const recordsPanel = h("div", { style: { flex: 1, minWidth: 340, border: "1px solid #e7e6e2", borderRadius: 14, background: "#fff", overflow: "hidden" } },
    h("div", { style: { font: "600 14px 'IBM Plex Sans'", padding: "16px 20px 12px" } }, "Expense Records"),
    recordsToolbar,
    h("table", { style: { width: "100%", borderCollapse: "collapse", font: "400 13px 'IBM Plex Sans'" } },
      h("thead", null, headerRow), h("tbody", null, bodyRows)));

  const body = h("div", { style: { display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap", marginTop: 8 } }, byCatPanel, recordsPanel);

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

  const head = h("div", { className: "drill-head", style: { marginTop: 14 } },
    h("div", { style: { minWidth: 0 } },
      h("div", { className: "eyebrow", style: { marginBottom: 10 } }, "Overhead Cost \xB7 Project Operating Costs"),
      h("h2", null, "Overhead Expenses"),
      h("div", { className: "sub" }, esc(project && project.name), project && project.code ? " \xB7 " + project.code : "")),
    !_staff() && h("button", { onClick: () => { if (_staff()) return; loadPcBuyers(); setEditingId(null); setReceiptFiles([]); setKeptReceipts([]); setForm({ category: "", amount: "", date: _ovhdLocalToday(), description: "", billingPeriodId: defaultPeriodId }); setPeriodOpen(false); setAdding(true); }, style: { display: "inline-flex", alignItems: "center", gap: 8, background: "var(--brand-green)", color: "#fff", border: 0, borderRadius: 10, padding: "11px 20px", font: "700 13px 'IBM Plex Sans'", cursor:"pointer", whiteSpace: "nowrap", flex: "none" } }, "+ Add Expense"));

  return h("section", { className: "drill" },
    h("button", { className: "back-btn", onClick: onBack, title: "Go back to Project Control" }, Ico.arrowL, " Back to Project Control"),
    h(ExpenseInboxMount, { folderId, label: project && project.name || "", kind: "overhead" }),
    head, ocmPanel, kpis, body, modal);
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
function LaborDrill({ project, onBack, laborTx, childMonths, contracts, folderPayroll, activeFolder, folderId, pmPaidByContractId }) {
// Icons for the contract action toolbar, so each action reads at a glance
// instead of being one of eight identical words. Every glyph is expressed as
// plain paths (circles/rects/polylines converted) so one helper renders them
// all. Design: "Labor Drill.dc.html" → 1a.
const _LC_ICON_PATHS = {
  ledger:    ["M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z", "M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"],
  statement: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M16 13H8", "M16 17H8"],
  raise:     ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M8 12l4-4 4 4", "M12 16V8"],
  edit:      ["M12 20h9", "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"],
  print:     ["M6 9V2h12v7", "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2", "M6 14h12v8H6z"],
  attach:    ["M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"],
  eye:       ["M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z", "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"],
  trash:     ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  // Linked Labor (migration 0113)
  link:      ["M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"],
  end:       ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z", "M9 9h6v6H9z"],
  history:   ["M3 3v5h5", "M3.05 13A9 9 0 1 0 6 5.3L3 8", "M12 7v5l4 2"]
};
function _lcIcon(name) {
  return /* @__PURE__ */ React.createElement(
    "svg",
    { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
    (_LC_ICON_PATHS[name] || []).map((d, i) => /* @__PURE__ */ React.createElement("path", { key: i, d }))
  );
}
// Per-JOB status badge. Same vocabulary as the worker-level badge one level up,
// because each job carries its own cap and can finish (or blow past it) while
// the worker as a whole is still running.
function _lcJobState(agreed, paid) {
  const pct = agreed > 0 ? Math.min(100, Math.max(0, paid / agreed * 100)) : 0;
  if (agreed <= 0) return { label: "No cap", cls: "lc2-badge-none", pct: 0 };
  if (paid > agreed) return { label: "Over cap", cls: "lc2-badge-over", pct };
  if (paid >= agreed) return { label: "Completed", cls: "lc2-badge-done", pct };
  // Percent first: it's the number the eye is hunting for, and leading with it
  // lines the figures up down the column instead of burying each one behind a
  // word of a different length.
  return { label: pct.toFixed(0) + "% · In progress", cls: "lc2-badge-ongoing", pct };
}
// "Jul 27, 2026" — date only. fmtDateTime appends the clock time, which is
// noise on a "latest payment" caption.
function _lcDayLabel(v) {
  if (!v) return "";
  const s = String(v);
  const d = new Date(s.includes("T") && s.length > 10 ? s : s.slice(0, 10) + "T00:00:00");
  if (isNaN(d.getTime())) return s;
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
// "Jobs agreed with Mark". Worker names fall back to "—" when unknown, which
// would read as "Jobs agreed with —", so only use a real word.
function _lcFirstName(n) {
  const first = String(n || "").trim().split(/\s+/)[0] || "";
  return /[A-Za-zÀ-ɏ]/.test(first) ? first : "this worker";
}
  const rc = React.createElement;
  const [tab, setTab] = React.useState("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [soaOpen, setSoaOpen] = React.useState(false);
  const [openW, setOpenW] = React.useState({});
  // Which job is open inside each worker — one at a time, so the body is never
  // four payment tables stacked on top of each other. Keyed by worker name;
  // an absent key means "untouched" and the first job opens by default.
  const [openJob, setOpenJob] = React.useState({});
  // Labor ⇄ Out Source segment (migration 0057). `labor_contracts` holds both
  // kinds; this picks which one the tracker is showing. Out Source contracts are
  // VENDOR subcontracts — they are drawn down by the same payroll rows, so their
  // pesos stay in the Labor bucket and the money model is untouched. The split
  // below is DERIVED from each payment's contract, never stamped on the payroll row.
  const [lcSeg, setLcSeg] = React.useState("labor");
  // Linked Labor (migration 0113): a LINKED contract's card is its ACCOUNT, so
  // two linked people who share a typed name never share a card or a statement.
  // Unlinked contracts keep today's key, the trimmed name. Linked accounts'
  // names and worker numbers load once (js/linked-labor.js); no peso is involved.
  const _LL = window.LinkedLabor || null;
  const _cardKey = (c) => (_LL ? _LL.cardKey(c) : (((c && c.workerName) || "—").trim() || "—"));
  const [_llTick, _setLlTick] = React.useState(0);
  React.useEffect(() => {
    if (!_LL) return;
    const ids = (contracts || []).filter((c) => c && c.workerId).map((c) => c.workerId);
    if (ids.length) _LL.people(ids).then(() => _setLlTick((n) => n + 1));
    _LL.me().then(() => _setLlTick((n) => n + 1));
  }, [contracts]);
  const _isOutsourceC = (c) => (typeof window.lcIsOutsource === "function" ? window.lcIsOutsource(c) : !!c && c.category === "outsource");
  // Lumpsum works (migration 0062): ONE capped contract listing several works,
  // paid by a single payment stream. Deliberately NOT a third segment — a
  // lumpsum is still a labor (or Out Source) contract, so the filters above are
  // untouched and it simply renders as one job card carrying its works.
  // Falls back to the same rule expenses-module.js uses, so a missing helper (or
  // an unapplied migration) reads as an empty list and the old card comes back.
  const _lcWorks = (c) => (typeof window.lcWorksList === "function"
    ? window.lcWorksList(c)
    : (Array.isArray(c && c.works) ? c.works.map((w) => String(w || "").trim()).filter(Boolean) : []));
  const _osIds = React.useMemo(() => {
    const set = /* @__PURE__ */ new Set();
    (contracts || []).forEach((c) => { if (_isOutsourceC(c)) set.add(c.id); });
    return set;
  }, [contracts]);
  const _segContracts = React.useMemo(
    () => (contracts || []).filter((c) => _isOutsourceC(c) === (lcSeg === "outsource")),
    [contracts, lcSeg]
  );
  const _lcCounts = React.useMemo(() => {
    let os = 0, lab = 0;
    (contracts || []).forEach((c) => { _isOutsourceC(c) ? os++ : lab++; });
    return { labor: lab, outsource: os };
  }, [contracts]);
  // In-house vs outsourced, across the WHOLE labor bucket — a reading aid on the
  // header, not a new bucket. Labor itself is still one number everywhere else.
  const _laborSplit = React.useMemo(() => {
    let os = 0, inh = 0;
    (laborTx || []).forEach((t) => {
      const a = Number(t.amount) || 0;
      if (t.contractId && _osIds.has(t.contractId)) os += a; else inh += a;
    });
    return { outsource: os, inhouse: inh };
  }, [laborTx, _osIds]);
  const soaRef = React.useRef(null);
  React.useEffect(() => {
    if (!soaOpen) return;
    const onDoc = (e) => { if (soaRef.current && !soaRef.current.contains(e.target)) setSoaOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [soaOpen]);
  // The Worker Statement list. A payment against a LINKED contract belongs to
  // that account (Linked Labor, 0113), not to whoever shares its typed name;
  // every other payment groups by typed name, as before.
  const workers = React.useMemo(() => {
    const m = {};
    const byId = {};
    (contracts || []).forEach((c) => { byId[c.id] = c; });
    laborTx.forEach((t) => {
      const lc = t.contractId ? byId[t.contractId] : null;
      const linked = !!(lc && lc.workerId);
      const n = linked ? _cardKey(lc) : (t.name || "\u2014");
      if (!m[n]) m[n] = { key: n, name: linked && _LL ? _LL.labelOf(lc) : n, role: t.role || "", total: 0, count: 0 };
      m[n].total += t.amount || 0; m[n].count++;
    });
    return Object.values(m).sort((a, b) => b.total - a.total);
  }, [laborTx, contracts, _llTick]);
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
    const map = new Map();
    sorted.forEach((m, i) => map.set(m.id, i + 1));
    return map;
  }, [childMonths]);
  const filtered = React.useMemo(() => {
    let result = tab === "all" ? laborTx : laborTx.filter((x) => x.type === tab);
    // Out Source shows only payments tagged to a vendor contract; Labor shows
    // everything else, untagged payroll included — so no payment ever vanishes.
    result = result.filter((x) => (!!(x.contractId && _osIds.has(x.contractId))) === (lcSeg === "outsource"));
    if (searchQuery.trim()) {
      const q2 = searchQuery.trim().toLowerCase();
      result = result.filter(
        (x) => (x.name || "").toLowerCase().includes(q2) || (x.role || "").toLowerCase().includes(q2)
      );
    }
    return result;
  }, [laborTx, tab, searchQuery, lcSeg, _osIds]);
  const exportCsv = () => {
    if (_staff()) return;
    const headers = ["Date", "Worker", "Role", "Category", "Hours", "Amount (PHP)"];
    const csvEsc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const rows = filtered.map((row) => [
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

  // ---- contract math (per worker) ----
  // "paid" combines this folder's own payroll entries with any payments logged
  // against the same contract id through a linked Project Management project's
  // Daily Expenses (weeklyBills) — otherwise a contract paid off in PM still
  // reads as unpaid here, since the two systems keep separate payment ledgers.
  const _isDailyC = (c) => (typeof window.lcIsDaily === "function" ? window.lcIsDaily(c) : !!c && c.payBasis === "daily");
  const _lcRows = (_segContracts || []).map((c) => {
    // DAILY (migration 0063) is UNCAPPED: there is no ceiling to be remaining of
    // and none to be a percentage of. Both stay 0 as inert placeholders and
    // `daily` tells every reader below to ignore them — reporting 0 remaining
    // would be a claim ("nothing left to pay"), not an absence.
    const daily = _isDailyC(c);
    const agreed = daily ? 0 : (Number(c.agreedAmount) || 0);
    const folderPaid = (folderPayroll || []).filter((p) => p.contractId === c.id).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const pmPaid = (pmPaidByContractId && pmPaidByContractId[c.id]) || 0;
    const paid = folderPaid + pmPaid;
    const remaining = daily ? 0 : agreed - paid;
    const pct = (!daily && agreed > 0) ? Math.min(100, Math.max(0, paid / agreed * 100)) : 0;
    return { c, agreed, paid, remaining, pct, daily };
  });
  const _lcByWorker = {};
  _lcRows.forEach((r) => {
    const w = _cardKey(r.c);
    (_lcByWorker[w] = _lcByWorker[w] || []).push(r);
  });
  // What a card is called: the typed name, or for a linked account the recorded
  // name and its worker number ("Juan Cruz \u00b7 W-0013").
  const _wLabel = (w) => {
    if (!(_LL && _LL.isAccountKey(w))) return w;
    const r0 = (_lcByWorker[w] || [])[0];
    return r0 ? _LL.labelOf(r0.c) : w;
  };
  const _lcWorkers = Object.keys(_lcByWorker);
  // Daily rows contribute a real `paid` but no cap, so folding them into one
  // total would subtract their payments from a ceiling they were never drawn
  // against — the header would read "Over by" against an untouched cap. The
  // balance is the CAPPED balance; daily spend is reported beside it.
  const _lcTotAgreed = _lcRows.reduce((s, r) => s + (r.daily ? 0 : r.agreed), 0);
  const _lcTotPaidCap = _lcRows.reduce((s, r) => s + (r.daily ? 0 : r.paid), 0);
  const _lcTotPaidDay = _lcRows.reduce((s, r) => s + (r.daily ? r.paid : 0), 0);
  const _lcTotPaid = _lcTotPaidCap + _lcTotPaidDay;
  const _lcTotRem = _lcTotAgreed - _lcTotPaidCap;

  // ---- payments grouped by worker (respects category tab + search) ----
  // A payment LINKED to a contract groups under that CONTRACT's worker name, so a
  // mismatched typed name (e.g. "Mark Frias" on the payment vs "Mark Frias
  // (Demolition)" on the contract) doesn't split it into a phantom "No contract"
  // row \u2014 the contract link wins over the free-typed name.
  const _cWorkerById = {};
  _lcRows.forEach((r) => { _cWorkerById[r.c.id] = _cardKey(r.c); });
  const _payByWorker = {};
  filtered.forEach((p) => {
    const w = (p.contractId && _cWorkerById[p.contractId]) || (p.name || "\u2014").trim() || "\u2014";
    (_payByWorker[w] = _payByWorker[w] || []).push(p);
  });
  const q = searchQuery.trim().toLowerCase();
  const _union = Array.from(new Set([..._lcWorkers, ...Object.keys(_payByWorker)]));
  const _allWorkers = _union.filter((w) => {
    if (!q) return true;
    if (_wLabel(w).toLowerCase().includes(q)) return true;
    if ((_payByWorker[w] || []).length) return true;
    if ((_lcByWorker[w] || []).some((r) => (String(r.c.scope || "") + String(r.c.role || "")).toLowerCase().includes(q))) return true;
    return false;
  }).sort((a, b) => _wLabel(a).localeCompare(_wLabel(b)));

  const toggle = (w) => setOpenW((s) => ({ ...s, [w]: !s[w] }));

  // Contract action toolbar, footer of an open job card. Grouped by purpose —
  // records · modify · documents — with Delete isolated at the far end so it
  // can't be mistaken for a peer action.
  const _lcJobActions = (w, r) => _staff() ? null : rc("div", { className: "lc2-cactions" },
    rc("div", { className: "lc2-cgrp" },
      rc("button", { className: "primary", onClick: () => window.lcOpenLedger && window.lcOpenLedger(r.c.id) }, _lcIcon("ledger"), "Ledger"),
      rc("button", { onClick: () => window.printWorkerLaborSOA && window.printWorkerLaborSOA(w, project.id, lcSeg) }, _lcIcon("statement"), lcSeg === "outsource" ? "Vendor statement" : "Worker statement")
    ),
    rc("span", { className: "lc2-cdiv" }),
    rc("div", { className: "lc2-cgrp" },
      rc("button", { onClick: () => window.lcOpenRaiseCap && window.lcOpenRaiseCap(r.c.id) }, _lcIcon("raise"), "Raise cap"),
      rc("button", { onClick: () => window.lcOpenEdit && window.lcOpenEdit(r.c.id) }, _lcIcon("edit"), "Edit contract")
    ),
    rc("span", { className: "lc2-cdiv" }),
    rc("div", { className: "lc2-cgrp" },
      // Prints the WORKER's one agreement (every job of theirs, at their combined
      // amount) — not this job alone. Same sheet from whichever job it is opened.
      rc("button", { onClick: () => window.lcOpenAgreement && window.lcOpenAgreement(r.c.id) }, _lcIcon("print"), lcSeg === "outsource" ? "Print agreement" : "Worker agreement"),
      // e.currentTarget (not e.target) — the click can land on the icon, and
      // lcAddFile anchors its picker to the button itself.
      rc("button", { onClick: (e) => window.lcAddFile && window.lcAddFile(r.c.id, e.currentTarget) }, _lcIcon("attach"), "Add file"),
      rc("button", { onClick: () => window.lcViewFiles && window.lcViewFiles(r.c.id) }, _lcIcon("eye"), "View")
    ),
    // Linked Labor (0113): the WorkMate account (main owner only), End /
    // Reopen and the contract's history (owner accounts; it holds amounts).
    _LL ? rc("span", { className: "lc2-cdiv" }) : null,
    _LL ? rc("div", { className: "lc2-cgrp" },
      (_LL.isMainOwnerNow() && !_isOutsourceC(r.c))
        ? rc("button", { onClick: () => _LL.openLinkDialog(r.c, project && project.name) }, _lcIcon("link"), r.c.workerId ? "Account" : "Link account")
        : null,
      rc("button", { onClick: () => (r.c.endedAt ? _LL.confirmReopen(r.c) : _LL.confirmEnd(r.c)) }, _lcIcon("end"), r.c.endedAt ? "Reopen" : "End"),
      rc("button", { onClick: () => _LL.openHistory(r.c) }, _lcIcon("history"), "History")
    ) : null,
    rc("button", { className: "danger", title: "Delete contract", onClick: () => window.lcDelete && window.lcDelete(r.c.id) }, _lcIcon("trash"), "Delete")
  );

  // Staff see the pesos they enter, so NOTHING here may measure those pesos
  // against a contract's agreed total: no percentage, bar, balance or
  // Ongoing / Completed / Over cap word. Any of them, beside the pesos paid,
  // states the total (owner decision 2026-11-09). A daily job has no total.

  // `agreed` is 0 for uncapped payments, which get no footer. `paidTotal` is
  // the job's true paid figure (folder + linked PM payments), which is why it
  // is passed in rather than summed off the visible \u2014 tab- and
  // search-filtered \u2014 rows.
  const payRows = (list, agreed, paidTotal, daily) => {
    const sorted = [...list].sort((a, b) => new Date(b.dateTime || b.date || 0) - new Date(a.dateTime || a.date || 0));
    return rc("table", { className: "lc2-tx" },
      rc("thead", null, rc("tr", null,
        rc("th", null, "When it was paid"),
        rc("th", null, "For"),
        rc("th", { className: "r" }, "Amount"),
        rc("th", { className: "r" }, "")
      )),
      rc("tbody", null, sorted.map((p, i) => rc("tr", { key: p.id || i },
        rc("td", null, fmtDateTime(p.dateTime || p.date)),
        rc("td", null, rc("span", { className: "lc2-mile" }, p.payMilestone ? (p.payMilestone.charAt(0).toUpperCase() + p.payMilestone.slice(1)) : "Payment"),
          p.pettyCashBy ? rc("span", { className: "lc2-mile lc2-petty", title: "Paid from a staff buyer's petty cash" }, _pcTag(p.pettyCashBy)) : null),
        rc("td", { className: "r amt" }, "\u20B1 " + peso(Number(p.amount) || 0)),
        rc("td", { className: "r" },
          !_staff() && rc("button", { className: "lc2-rowbtn", title: "Receipt / Invoice", onClick: _pcMoneyAction(() => window.printSinglePayrollInvoice && window.printSinglePayrollInvoice(p.id)) }, Ico.receipt || "\u{1F9FE}"),
          rc("button", { className: "lc2-rowbtn", title: "Edit", onClick: () => window.openEditPayrollModal && window.openEditPayrollModal(p.id) }, Ico.pencil || "\u270E"),
          rc("button", { className: "lc2-rowbtn", title: "Delete", onClick: () => window.deletePayroll && window.deletePayroll(p.id) }, Ico.trash || "\u{1F5D1}")
        )
      ))),
      // DAILY (migration 0063) has no cap, so the footer states the running
      // total on its own \u2014 omitting it (the old `agreed > 0` gate) would drop
      // the ONE figure that matters on an uncapped hire. Staff still see no
      // peso: without a cap there is no percentage either, so they get "\u2014".
      (daily || agreed > 0) ? rc("tfoot", null, rc("tr", null,
        rc("td", null, daily
          ? "Paid so far \u00B7 no agreed total"
          : (_staff() ? "Paid so far \u00B7 of the agreed job" : "Paid so far \u00B7 of \u20B1 " + peso(agreed) + " agreed")),
        rc("td", null, ""),
        rc("td", { className: "r amt" }, "\u20B1 " + peso(paidTotal)),
        rc("td", null, "")
      )) : null
    );
  };

  // Every contract under a worker is its own numbered card carrying its own
  // balance. One card is open at a time; the rest collapse to a single
  // scannable line, so a worker with four jobs never renders as four stacked
  // payment tables. Design: "Labor Contract Block - 2a.dc.html" → 2a.
  const workerBody = (w, crows, pays) => {
    const blocks = [];
    // Absent key = untouched, so job 1 starts open. An explicit null means the
    // user closed the last open job and wants them all shut.
    const openId = Object.prototype.hasOwnProperty.call(openJob, w)
      ? openJob[w]
      : (crows[0] && crows[0].c.id);
    const toggleJob = (id, isOpen) => setOpenJob((s) => ({ ...s, [w]: isOpen ? null : id }));
    if (crows.length) {
      blocks.push(rc("div", { key: "_jobshead", className: "lc2-jobs-head" },
        rc("div", { className: "lc2-jobs-lbl" }, "Jobs agreed with " + _lcFirstName(_wLabel(w)) + " — " + crows.length),
        crows.length > 1 ? rc("div", { className: "lc2-jobs-hint" }, "Tap a job to open it") : null
      ));
    }
    crows.forEach((r, i) => {
      const isOpen = r.c.id === openId;
      const cpays = pays.filter((p) => p.contractId === r.c.id);
      const st = _lcJobState(r.agreed, r.paid);
      const nPay = cpays.length + " payment" + (cpays.length === 1 ? "" : "s");
      // Latest payment date, compared as raw strings — they are ISO, so they
      // sort correctly, and Math.max over Date objects would give NaN.
      const latest = cpays.reduce((best, p) => {
        const v = String(p.dateTime || p.date || "");
        return v > best ? v : best;
      }, "");
      // Open, the money is spelled out in the table below, so the caption
      // carries recency instead. Closed, this line IS the balance.
      // Lumpsum contracts (migration 0062) carry a list of works inside ONE cap.
      // The count leads the caption because it is what makes this card different
      // from the four beside it — one row standing for five works, not one job.
      const works = _lcWorks(r.c);
      const wLead = works.length ? works.length + " work" + (works.length === 1 ? "" : "s") + " · " : "";
      const sub = (isOpen || (_staff() && !r.daily))
        ? wLead + nPay + (latest ? " · latest " + _lcDayLabel(latest) : "")
        : wLead + nPay + " · " + (_staff()
            ? "daily basis"
            : (r.daily
                ? "₱ " + peso(r.paid) + " paid · no agreed total"
                : "₱ " + peso(r.paid) + " paid of ₱ " + peso(r.agreed)));
      blocks.push(rc("div", { key: r.c.id, className: "lc2-job" + (isOpen ? " open" : "") },
        rc("div", {
          className: "lc2-job-head",
          role: "button",
          tabIndex: 0,
          "aria-expanded": isOpen,
          onClick: () => toggleJob(r.c.id, isOpen),
          onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleJob(r.c.id, isOpen); } }
        },
          rc("span", { className: "lc2-num" }, String(i + 1)),
          rc("div", { className: "lc2-job-id" },
            rc("div", { className: "lc2-job-name" }, r.c.scope || "Untitled job",
              works.length ? rc("span", { className: "lc2-lump", title: "One capped agreement covering " + works.length + " works — paid as a single stream" }, "Lumpsum") : null,
              r.daily ? rc("span", { className: "lc2-lump lc2-daily", title: "No agreed total — paid per day, tagged on its own" }, "Daily") : null,
              // Linked Labor (0113): ended — it keeps its payments and balance.
              r.c.endedAt ? rc("span", { className: "lc2-lump lc2-ended", title: "Ended — it keeps its payments and its balance, and can still be paid to settle it" }, "Ended") : null
            ),
            rc("div", { className: "lc2-job-sub" }, sub)
          ),
          // Peso balance — dropped outright for staff, the same way the worker
          // header's Remaining column is, and so is the badge of a capped job.
          _staff() ? null : rc("div", { className: "lc2-job-rem" },
            rc("div", { className: "lc2-job-rem-lbl" }, r.daily ? "Paid so far" : (r.remaining < 0 ? "Over by" : "Still to pay")),
            rc("div", { className: "lc2-job-rem-val" + (!r.daily && r.remaining < 0 ? " neg" : "") }, "₱ " + peso(r.daily ? r.paid : Math.abs(r.remaining)))
          ),
          (_staff() && r.agreed > 0) ? null : rc("span", { className: "lc2-badge " + st.cls }, st.label),
          rc("svg", { className: "lc2-job-chev", width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("polyline", { points: "6 9 12 15 18 9" }))
        ),
        isOpen ? rc("div", { className: "lc2-job-body" },
          // Linked Labor (0113), owner accounts: who sees this agreement on the phone.
          (!_staff() && _LL && !_isOutsourceC(r.c)) ? rc("div", { className: "lc2-link" + (r.c.workerId ? " on" : "") },
            r.c.workerId
              ? "WorkMate: " + (_LL.personOf(r.c.workerId)
                  ? _LL.personOf(r.c.workerId).name + " · " + _LL.workerNo(_LL.personOf(r.c.workerId).no)
                  : "a linked account") + " sees this agreement on their phone"
              : "Not linked to a WorkMate account"
          ) : null,
          // The works this ONE cap covers. No amount per line, deliberately:
          // a lumpsum has a single agreed total and a single payment stream, so
          // a per-work peso figure would invent a balance nobody agreed to.
          works.length ? rc("div", { className: "lc2-works" },
            rc("div", { className: "lc2-works-lbl" }, "Works covered by this one contract — " + works.length),
            rc("div", { className: "lc2-works-list" }, works.map((wk, wi) => rc("div", { key: wi, className: "lc2-work" },
              rc("span", { className: "lc2-work-n" }, String(wi + 1)), wk)))
          ) : null,
          cpays.length ? payRows(cpays, r.agreed, r.paid, r.daily) : rc("div", { className: "lc2-none" }, "No payments recorded against this contract yet."),
          _lcJobActions(w, r)
        ) : null
      ));
    });
    const uncapPays = pays.filter((p) => !p.contractId);
    if (uncapPays.length) {
      const uncapTot = uncapPays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      blocks.push(rc("div", { key: "_uncap", className: "lc2-cblock" },
        rc("div", { className: "lc2-cblock-head" },
          rc("div", { className: "lc2-cscope" }, "Other (uncapped) payments"),
          // No contract behind these, so there is nothing to take a percentage
          // OF \u2014 staff get the payment count instead of an invented ratio.
          rc("div", { className: "lc2-cmeta" }, _staff()
            ? uncapPays.length + " payment" + (uncapPays.length === 1 ? "" : "s")
            : "Total \u20B1 " + peso(uncapTot))
        ),
        payRows(uncapPays, 0, uncapTot)
      ));
    }
    if (!blocks.length) blocks.push(rc("div", { key: "_empty", className: "lc2-none" }, "No payments yet."));
    return blocks;
  };

  const workerRow = (w) => {
    const crows = _lcByWorker[w] || [];
    const pays = _payByWorker[w] || [];
    const hasContract = crows.length > 0;
    // CAPPED and DAILY jobs are summed APART (migration 0063). A daily job
    // contributes a real `paid` but no cap, so one combined total would
    // subtract its payments from a ceiling they were never drawn against — a
    // worker on one 50,000 pakyaw job plus a daily hire paid 20,000 would read
    // "Over cap by 20,000" against a cap they had not touched. The balance is
    // the CAPPED jobs' balance; daily spend is stated beside it, never inside it.
    const cappedRows = crows.filter((r) => !r.daily);
    const dailyRows = crows.filter((r) => r.daily);
    const allDaily = hasContract && cappedRows.length === 0;
    const agreed = cappedRows.reduce((s, r) => s + r.agreed, 0);
    const paidCap = cappedRows.reduce((s, r) => s + r.paid, 0);
    const paidDay = dailyRows.reduce((s, r) => s + r.paid, 0);
    const paid = paidCap + paidDay;                 // what the worker got, all in
    const remaining = agreed - paidCap;
    const pct = agreed > 0 ? Math.min(100, Math.max(0, paidCap / agreed * 100)) : 0;
    const totalPaidAll = pays.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    let status = "Ongoing", scls = "lc2-badge-ongoing", barcls = "lc2-bar-ok";
    if (!hasContract) { status = "No contract"; scls = "lc2-badge-none"; }
    else if (allDaily) { status = "Daily basis"; scls = "lc2-badge-ongoing"; }
    else if (paidCap >= agreed) {
      if (paidCap > agreed) { status = "Over cap"; scls = "lc2-badge-over"; barcls = "lc2-bar-over"; }
      else { status = "Completed"; scls = "lc2-badge-done"; barcls = "lc2-bar-done"; }
    }
    const open = !!openW[w];
    const role = (crows[0] && crows[0].c.role) || (pays[0] && pays[0].role) || "";
    const payType = crows[0] && crows[0].c.payType;
    const wl = _wLabel(w);                          // the card's name (Linked Labor: + worker number)
    const initial = (wl || "?").trim().charAt(0).toUpperCase() || "?";
    // A daily hire is never "Completed" by arithmetic — only by the owner
    // closing it — so an all-daily card never collapses to the done state.
    const isDone = hasContract && !allDaily && paidCap >= agreed && paidCap <= agreed;
    // Which jobs ONE agreement covers, asked of the module that builds the sheet
    // (lcWorkerContracts) rather than guessed from this card — nameless
    // contracts share a "—" card but never share an agreement. BOTH kinds get a
    // sheet (owner's call, 2026-09-05): a vendor's is the Out Source agreement,
    // a worker's is the employee manual, and lcWorkerContracts already keeps the
    // two on separate sheets. Staff never see it: the sheet states the agreed
    // amount in pesos, and staff see no peso figure anywhere on this screen.
    const agrJobs = (hasContract && !_staff() && window.lcWorkerContracts)
      ? window.lcWorkerContracts(crows[0].c) : [];
    // Match Project Management's Contracts card: once a contract is fully paid,
    // show just the word "Completed" \u2014 no bar, no "paid of agreed" caption, no
    // "Remaining \u20B10.00" \u2014 instead of the same info repeated three ways.
    return rc("div", { key: w, className: "lc2-acc" + (open ? " open" : "") },
      rc("div", { className: "lc2-acc-head", onClick: () => toggle(w) },
        rc("div", { className: "lc2-av" }, initial),
        rc("div", { className: "lc2-id" },
          rc("div", { className: "lc2-name" }, wl),
          rc("div", { className: "lc2-role" }, role || "\u2014",
            payType ? rc("span", { className: "lc2-type lc2-type-" + (payType === "inhouse" ? "in" : "pk") }, payType === "inhouse" ? "In-house" : "Pakyaw") : null
          )
        ),
        rc("div", { className: "lc2-mid" },
          !hasContract
            ? rc("div", { className: "lc2-mid-cap" }, pays.length + " payment" + (pays.length === 1 ? "" : "s") + " \u00B7 no capped contract")
            : (isDone && !_staff())
            ? null
            : rc(React.Fragment, null,
                // Staff get the job's name alone: a bar is a share of the contract,
                // and collapsing once fully paid would say so by its absence.
                _staff() ? null : rc("div", { className: "lc2-bar" }, rc("div", { className: "lc2-bar-fill " + barcls, style: { width: (allDaily ? 0 : pct).toFixed(1) + "%" } })),
                rc("div", { className: "lc2-mid-cap" },
                  [allDaily
                    ? (_staff() ? "daily basis" : "\u20B1 " + peso(paid) + " paid \u00B7 no agreed total")
                    : (_staff() ? ""
                        : "\u20B1 " + peso(paidCap) + " paid of \u20B1 " + peso(agreed)
                          + (paidDay > 0 ? " \u00B7 +\u20B1 " + peso(paidDay) + " daily" : "")),
                   crows.length === 1 && crows[0].c.scope ? crows[0].c.scope : crows.length + (crows.length === 1 ? " job" : " jobs")
                  ].filter(Boolean).join(" \u00B7 "))
              )
        ),
        // The Remaining column says what is left of the agreed total, so staff
        // never get it, in pesos or any other form.
        (isDone || _staff())
          ? null
          : rc("div", { className: "lc2-rem" },
              rc("div", { className: "lc2-rem-lbl" }, allDaily ? "Paid so far" : (hasContract ? (remaining < 0 ? "Over by" : "Still to pay") : "Total paid")),
              rc("div", { className: "lc2-rem-val" + (!allDaily && remaining < 0 ? " neg" : ((hasContract && !allDaily) ? "" : " muted")) },
                allDaily ? "\u20B1 " + peso(paid)
                  : (remaining < 0 ? "\u2212 \u20B1 " + peso(Math.abs(remaining)) : "\u20B1 " + peso(hasContract ? remaining : totalPaidAll)))
            ),
        // Staff: Ongoing, Completed and Over cap all compare the pesos paid with
        // the total. "No contract" and "Daily basis" don't.
        (_staff() && hasContract && !allDaily) ? null : rc("span", { className: "lc2-badge " + scls }, (status === "Ongoing" && !allDaily ? pct.toFixed(0) + "% \u00B7 " : "") + status),
        // ONE work agreement per worker (lcViewAgreement in expenses-module.js):
        // the sheet lists every job in this card and its agreed amount is their
        // total, so the button belongs on the worker header rather than on each
        // job. A vendor's sheet is the Out Source agreement, not the employee
        // manual — lcViewAgreement picks the template off the contract.
        agrJobs.length
          ? rc("button", {
              className: "lc2-agr",
              title: "Open " + wl + "’s " + (lcSeg === "outsource" ? "Out Source agreement" : "work agreement")
                + " — all " + agrJobs.length + " job" + (agrJobs.length === 1 ? "" : "s")
                + ", ₱ " + peso(agrJobs.reduce((s, j) => s + (Number(j.agreedAmount) || 0), 0)) + " total",
              onClick: (e) => { e.stopPropagation(); window.lcOpenAgreement && window.lcOpenAgreement(agrJobs[0].id); }
            }, _lcIcon("print"), " Agreement")
          : null,
        // Collapse a worker's separate jobs into ONE lumpsum contract (migration
        // 0062). Only offered where it means something: two or more jobs to
        // merge, and never to staff — it rewrites caps and payment tags, which
        // is a money action like the peso figures hidden from them elsewhere.
        (crows.length > 1 && !_staff())
          ? rc("button", {
              className: "lc2-merge",
              title: "Combine " + wl + "’s " + crows.length + " jobs into one lumpsum contract — "
                + "₱ " + peso(agreed) + " under a single cap, paid once instead of split "
                + crows.length + " ways",
              // The first job's id, not the name: a linked account's card is that
              // account, and lcOpenMerge takes the same person's contracts only.
              onClick: (e) => { e.stopPropagation(); window.lcOpenMerge && window.lcOpenMerge(crows[0].c.id); }
            }, "Merge")
          : null,
        rc("button", { className: "lc2-pay", onClick: (e) => { e.stopPropagation(); openAddEntry("labor", childMonths, activeFolder); } }, Ico.plus, " Pay"),
        rc("svg", { className: "lc2-chev", width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "#A1A1A6", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("polyline", { points: "6 9 12 15 18 9" }))
      ),
      open ? rc("div", { className: "lc2-acc-body" }, workerBody(w, crows, pays)) : null
    );
  };

  // Staff see labor in pesos, so never the share of contract (it would reveal
  // the contract value).
  const pctChip = project.revenue > 0 && !_staff() ? (project.labor / project.revenue * 100).toFixed(1) + "%" : "\u2014";

  return rc("section", { className: "drill lc2-drill" },
    rc("button", { className: "back-btn", onClick: onBack, title: "Go back to Project Control" }, Ico.arrowL, " Back to Project Control"),
    rc(ExpenseInboxMount, { folderId, label: project && project.name || "", kind: "labor" }),
    rc("div", { className: "drill-head" },
      rc("div", null,
        rc("div", { className: "eyebrow", style: { marginBottom: 8 } }, lcSeg === "outsource" ? "Labor Cost \u00B7 Out Source" : "Labor Cost \u00B7 Worker Tracker"),
        rc("h2", null, "Labor", rc("span", { style: { fontFamily: "var(--sans)", color: "var(--brand-green)", fontWeight: 700, fontSize: "22px", letterSpacing: "0.02em", marginLeft: 18, background: "rgba(26,90,58,0.12)", padding: "8px 20px", borderRadius: "999px", whiteSpace: "nowrap", verticalAlign: "middle", fontVariantNumeric: "tabular-nums" } }, pctChip)),
        rc("div", { className: "sub" }, project.name, " \u00B7 ", project.code),
        // Reading aid only. Out Source pesos ARE Labor \u2014 this splits the one
        // bucket for the eye, it does not create a second one.
        _laborSplit.outsource > 0 ? rc("div", { className: "sub", style: { marginTop: 4, fontSize: 12.5 } },
          "In-house ", rc("b", null, "\u20B1 " + peso(_laborSplit.inhouse)),
          "  \u00B7  ",
          rc("span", { style: { color: "#5b3f96" } }, "Out Source ", rc("b", null, "\u20B1 " + peso(_laborSplit.outsource)))
        ) : null
      ),
      rc("div", { style: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" } },
        !_staff() && rc("div", { ref: soaRef, style: { position: "relative" } },
          rc("button", { type: "button", className: "lc2-ghost" + (soaOpen ? " open" : ""), onClick: () => setSoaOpen((o) => !o), title: "Generate a worker's Statement of Account" },
            rc("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" }, rc("path", { d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" }), rc("polyline", { points: "14 2 14 8 20 8" }), rc("line", { x1: 16, y1: 13, x2: 8, y2: 13 }), rc("line", { x1: 16, y1: 17, x2: 8, y2: 17 })),
            " Worker Statement"),
          soaOpen && rc("div", { className: "pcf-soa-pop" },
            rc("div", { className: "pcf-soa-head" }, rc("div", { className: "t" }, "Worker Statement"), rc("div", { className: "s" }, "Select a worker to generate their SOA")),
            rc("div", { className: "pcf-soa-list" }, workers.length === 0 ? rc("div", { className: "pcf-soa-empty" }, "No workers yet.") : workers.map((wk) => rc("button", { key: wk.key || wk.name, type: "button", className: "pcf-soa-item", onClick: () => { setSoaOpen(false); if (!_staff()) window.printWorkerLaborSOA && window.printWorkerLaborSOA(wk.key || wk.name, project.id, lcSeg); } },
              rc("span", { className: "pcf-soa-av" }, (wk.name || "?").trim().charAt(0).toUpperCase() || "?"),
              rc("span", { className: "pcf-soa-info" }, rc("span", { className: "pcf-soa-name" }, wk.name), rc("span", { className: "pcf-soa-sub" }, (wk.role || "\u2014") + " \u00B7 " + wk.count + " " + (wk.count === 1 ? "entry" : "entries"))),
              rc("span", { className: "pcf-soa-amt" }, "\u20B1 ", peso(wk.total)))))
          )
        ),
        // The blank agreement each printed sheet is stamped onto. There are TWO
        // (settings/workerAgreement and settings/outsourceAgreement) and this
        // edits whichever the open tab is about — the editor had no button at
        // all before, so the vendor template would have been unreachable.
        // Owner-only: it rewrites a document every printed contract inherits.
        !_staff()
          ? rc("button", { className: "lc2-ghost", onClick: () => window.lcOpenAgrTemplate && window.lcOpenAgrTemplate(lcSeg),
              title: lcSeg === "outsource"
                ? "Upload or edit the blank Out Source agreement every vendor sheet is stamped onto"
                : "Upload or edit the blank Worker Agreement every worker sheet is stamped onto" },
              _lcIcon("print"), lcSeg === "outsource" ? " Out Source template" : " Worker template")
          : null,
        !_staff() && rc("button", { className: "lc2-ghost", onClick: _pcMoneyAction(() => window.lcOpenNew && window.lcOpenNew(lcSeg)) }, Ico.plus, lcSeg === "outsource" ? " New Out Source contract" : " New Contract"),
        rc("button", { className: "btn-primary", onClick: () => openAddEntry("labor", childMonths, activeFolder) }, Ico.plus, " Add Payment")
      )
    ),
    // Labor \u21c4 Out Source (migration 0057). Green = in-house workers,
    // purple = outside vendors \u2014 the same colour language the PM module uses for
    // the same idea, so the two systems read alike. Always rendered, even when a
    // side is empty, or there would be no way back to it.
    rc("div", { className: "lc2-seg", style: { display: "flex", gap: 8, background: "#f6f5f2", border: "1px solid #ecebe6", borderRadius: 13, padding: 5, margin: "0 0 14px", maxWidth: 480 } },
      [["labor", "Labor", _lcCounts.labor, "#157a52", "#0f6342", "#eaf4ef"], ["outsource", "Out Source", _lcCounts.outsource, "#7a5bb5", "#5b3f96", "#efeaf8"]].map(
        ([key, label, count, accent, accentDark, soft]) => {
          const on = lcSeg === key;
          return rc("button", {
            key,
            type: "button",
            onClick: () => setLcSeg(key),
            "aria-pressed": on,
            style: {
              flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              borderRadius: 10, padding: 11, cursor: "pointer", fontSize: 13.5, fontWeight: 700,
              fontFamily: "inherit", transition: "all .15s",
              background: on ? soft : "transparent",
              border: "1.5px solid " + (on ? accent : "transparent"),
              color: on ? accentDark : "#7c7b75"
            }
          }, label, rc("span", { style: { fontSize: 11, fontWeight: 700, opacity: .85, background: "rgba(0,0,0,.06)", borderRadius: 20, padding: "1px 7px" } }, String(count)));
        }
      )
    ),
    !_lcRows.length ? rc("div", { style: { padding: "26px 6px", textAlign: "center", color: "#9b9a94", fontSize: 13.5 } },
      lcSeg === "outsource"
        ? "No Out Source contracts yet. Click \u201c+ New Out Source contract\u201d to cap a vendor\u2019s job \u2014 then tag a payroll entry to it."
        : "No labor contracts yet."
    ) : null,
    _lcRows.length ? rc("div", { className: "lc2-totals" },
      // Total Agreed, and Remaining to Pay beside Paid So Far, are the contract
      // total by another name \u2014 staff see a dash for both.
      rc("div", { className: "lc2-tcell" }, rc("div", { className: "lc2-tlbl" }, "Total Agreed"), rc("div", { className: "lc2-tval" }, _staff() ? rc("span", { style: { color: "#908A81" } }, "\u2014") : "\u20B1 " + peso(_lcTotAgreed))),
      rc("div", { className: "lc2-tcell" }, rc("div", { className: "lc2-tlbl" }, "Paid So Far"), rc("div", { className: "lc2-tval" }, "\u20B1 " + peso(_lcTotPaid))),
      rc("div", { className: "lc2-tcell" }, rc("div", { className: "lc2-tlbl" }, "Remaining to Pay"), rc("div", { className: "lc2-tval" + (_staff() ? "" : (_lcTotRem < 0 ? " neg" : " accent")) }, _staff() ? rc("span", { style: { color: "#908A81" } }, "\u2014") : (_lcTotRem < 0 ? "\u2212 \u20B1 " + peso(Math.abs(_lcTotRem)) : "\u20B1 " + peso(_lcTotRem)))),
      rc("div", { className: "lc2-tcell lc2-tcell-last" }, rc("div", { className: "lc2-tlbl" }, "Contracts"), rc("div", { className: "lc2-tval" }, String(_lcRows.length), rc("span", { style: { fontSize: 13, color: "var(--ink-4)", fontFamily: "var(--sans)", fontWeight: 400 } }, " \u00B7 " + _lcWorkers.length + " workers")))
    ) : null,
    rc("div", { className: "lc2-toolbar" },
      rc("div", { style: { position: "relative", flex: "1 1 240px", minWidth: 200, maxWidth: 340 } },
        rc("input", { type: "text", placeholder: "Search worker or job\u2026", value: searchQuery, onChange: (e) => setSearchQuery(e.target.value), "aria-label": "Search labor entries", style: { width: "100%", padding: "9px 12px 9px 34px", border: "1.5px solid #e5e7eb", borderRadius: 10, fontSize: 13, outline: "none", boxSizing: "border-box", fontFamily: "inherit" } }),
        rc("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", stroke: "#9ca3af", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", style: { position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" } }, rc("circle", { cx: "11", cy: "11", r: "8" }), rc("path", { d: "m21 21-4.3-4.3" }))
      ),
      rc("div", { className: "panel-tabs" }, [["all", "All"], ["direct", "Direct"], ["liability", "Liability"]].map(
        ([k, l]) => rc("button", { key: k, className: tab === k ? "active" : "", onClick: () => setTab(k) }, l)
      )),
      !_staff() && rc("button", { className: "lc2-export", type: "button", onClick: exportCsv, title: "Export the currently visible payments as CSV" }, Ico.download, " Export CSV")
    ),
    rc("div", { className: "lc2-list" },
      _allWorkers.length === 0
        ? rc("div", { className: "lc2-empty" }, searchQuery ? "No workers match your search." : "No labor recorded yet. Click \u201CAdd Payment\u201D to record a payroll payment, or \u201CNew Contract\u201D to cap a worker\u2019s job.")
        : _allWorkers.map(workerRow)
    )
  );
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
// ── Billing & Reports ────────────────────────────────────────────────
// Three compact jump-off cards. Every figure here is a count or a percentage,
// never a peso amount — the money lives one click away in each module, so this
// row renders identically for staff and owner.
function BillingSummary({ billing }) {
  const b = billing;
  if (!b || !b.linked) {
    return /* @__PURE__ */ React.createElement("section", { className: "pc-summarize", style: { display: "block" } }, /* @__PURE__ */ React.createElement("div", { className: "pc-section-label" }, "Billing & Reports"), /* @__PURE__ */ React.createElement("div", { style: { fontSize: 13, color: "var(--ink-3)", lineHeight: 1.6 } }, "No linked billing yet. Create an ", /* @__PURE__ */ React.createElement("b", null, "Accomplishment Report (BOQ)"), " for this project under ", /* @__PURE__ */ React.createElement("b", null, "Billing & Reports"), " to connect Payment Requests and Invoices here."));
  }
  const jump = (view) => {
    if (typeof window.switchView !== "function") return;
    window.switchView(view);
    setTimeout(() => {
      try {
        if (view === "boqBuilder" && b.folderId && typeof window.boqSelectFolder === "function") {
          window.boqSelectFolder(b.folderId);
        } else if (view === "paymentRequests" && b.clientEmail) {
          const input = document.getElementById("prSearchInput");
          if (input) {
            input.value = b.clientEmail;
            if (typeof window.prFilterRequests === "function") window.prFilterRequests();
          }
        }
      } catch (e) {
      }
    }, 80);
  };
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  const cards = [
    {
      id: "boq", view: "boqBuilder", icon: Ico.doc, tone: " pc-icon-blue",
      title: "Accomplishment (BOQ)", sub: b.accPct.toFixed(0) + "% of scope billed",
      tip: "The Accomplishment Report (Bill of Quantities) — the priced breakdown of every work item and how much of each has been completed to date.",
      hint: "Open the Accomplishment Report (BOQ) for this project"
    },
    {
      id: "pr", view: "paymentRequests", icon: Ico.briefcase, tone: "",
      title: "Payment Requests",
      sub: b.prPending > 0 ? b.prPending + " awaiting approval" : plural(b.prCount, "request", "requests") + " · none pending",
      tip: "Requests for client payment tied to this project's billing. Track what has been requested, collected, and is still pending.",
      hint: "Open Payment Requests" + (b.clientEmail ? " (filtered to " + b.clientEmail + ")" : "")
    },
    {
      id: "inv", view: "invoices", icon: Ico.receipt, tone: " pc-icon-amber",
      title: "Invoices", sub: plural(b.invCount, "invoice", "invoices") + " · " + b.invIssued + " issued",
      tip: "Official invoices issued to the client for this project. Click to view, create, or send invoices.",
      hint: "Open Invoices"
    }
  ];
  return /* @__PURE__ */ React.createElement(
    React.Fragment,
    null,
    /* @__PURE__ */ React.createElement("div", { className: "pc-section-label" }, "Billing & Reports", b.clientEmail ? " \xB7 " + b.clientEmail : ""),
    /* @__PURE__ */ React.createElement("section", { className: "pc-rpt-row" }, cards.map((c) => /* @__PURE__ */ React.createElement(
      "button",
      { key: c.id, type: "button", className: "pc-rpt-card", onClick: () => jump(c.view), title: c.hint },
      /* @__PURE__ */ React.createElement("div", { className: "pc-cost-icon" + c.tone }, c.icon),
      /* @__PURE__ */ React.createElement(
        "span",
        { className: "pc-rpt-text" },
        /* @__PURE__ */ React.createElement("span", { className: "t" }, c.title, /* @__PURE__ */ React.createElement("span", { className: "pc-help-tip", "data-tip": c.tip, onClick: (e) => e.stopPropagation() }, "?")),
        /* @__PURE__ */ React.createElement("span", { className: "s" }, c.sub)
      ),
      /* @__PURE__ */ React.createElement("span", { className: "pc-rpt-arrow" }, Ico.arrowR)
    )))
  );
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
  const [payReqRaw, setPayReqRaw] = React.useState([]);
  const [invoicesRaw, setInvoicesRaw] = React.useState([]);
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
      db.collection("invoices").where("userId", "==", ownerId).onSnapshot(
        (s) => setInvoicesRaw(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
        skip
      ),
      db.collection("paymentRequests").where("ownerUid", "==", ownerId).onSnapshot(
        (s) => setPayReqRaw(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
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
    const clientEmail = boqDoc && boqDoc.clientEmail || "";
    const projectName = boqDoc && boqDoc.projectName || "";
    const prMatches = clientEmail ? payReqRaw.filter((r) => r.clientEmail === clientEmail && (!projectName || !r.projectName || r.projectName === projectName)) : [];
    const prRequested = prMatches.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const prCollected = prMatches.filter((r) => r.status === "verified").reduce((s, r) => s + (r.paidAmount != null ? Number(r.paidAmount) : Number(r.amount) || 0), 0);
    const prPending = prMatches.filter((r) => r.status !== "verified" && r.status !== "rejected").length;
    const clientNames = new Set(prMatches.map((r) => (r.clientName || "").trim()).filter(Boolean));
    const invMatches = invoicesRaw.filter((inv) => clientNames.has((inv.clientName || "").trim()));
    const invTotal = invMatches.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0);
    const invIssued = invMatches.filter((i) => i.status === "issued").length;
    return {
      linked: !!boqDoc,
      folderId: activeFolder.id,
      clientEmail,
      projectName,
      boqContract,
      boqAcc,
      accPct: boqContract > 0 ? boqAcc / boqContract * 100 : 0,
      prRequested,
      prCollected,
      prPending,
      prCount: prMatches.length,
      invTotal,
      invIssued,
      invCount: invMatches.length
    };
  }, [activeFolder, boqRaw, payReqRaw, invoicesRaw]);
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
  ), _ojt() && React.createElement(OjtStrip, { view: shownView, onOpen: setView, hasAdditionalWorks: childFolderStats.length > 0 }), shownView === "dashboard" && /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement(ProjectLedger, { project, inboxPending, finance }), /* @__PURE__ */ React.createElement(CostBudget, { project, summary: isOwner ? allocationSummary : null, childMonths, ...allocationCosts, allocationMap: isOwner ? visibleAllocationMap : {}, onOpen: setView, inboxPending, finance }), /* @__PURE__ */ React.createElement(KPIStrip, { project }), /* @__PURE__ */ React.createElement(FlowCards, { onOpen: setView, periodCount: childMonths.length, additionalWorksTotal, additionalWorksCount: childFolderStats.length, isAdditionalWorks: !!(activeFolder && activeFolder.parentFolderId) }), /* @__PURE__ */ React.createElement(BillingSummary, { billing }), /* @__PURE__ */ React.createElement(RecentEntries, { onOpen: setView, laborTx: laborOnlyTx, materialTx }), React.createElement(ExpenseInboxMount, { folderId: projectId, label: project && project.name || "" }), /* @__PURE__ */ React.createElement(NeedsAction, { allocationSummary: isOwner ? allocationSummary : null, inboxPending, onOpen: setView })), shownView === "labor" && /* @__PURE__ */ React.createElement(LaborDrill, { project, childMonths, onBack: () => setView("dashboard"), laborTx: laborOnlyTx, contracts: folderContracts, folderPayroll: contractPayroll, activeFolder, folderId: projectId, pmPaidByContractId }), shownView === "overhead" && /* @__PURE__ */ React.createElement(OverheadDrill, { key: projectId, project, childMonths, onBack: () => setView("dashboard"), overheadTx, indirectTx: overheadLaborTx, folderId: projectId, ocmPct: activeFolder ? Number(activeFolder.ocmPct) || 0 : 0, contractAmount: activeFolder ? Number(activeFolder.totalBudget) || 0 : 0, allTimeOverhead: allTimeOverheadSpent }), shownView === "additionalWorks" && /* @__PURE__ */ React.createElement(AdditionalWorksDrill, { project, onBack: () => setView("dashboard"), childFolders: childFolderStats, additionalWorksRaw, onOpenChild: (id) => { setProjectId(id); if (_ojt()) setRawView("material"); }, folderId: projectId, period }), shownView === "material" && /* @__PURE__ */ React.createElement(MaterialDrill, { project, childMonths, onBack: () => setView("dashboard"), materialTx, activeFolder, folderId: projectId }), shownView === "periods" && /* @__PURE__ */ React.createElement(BillingPeriodsDrill, { project, childMonths, ...allocationCosts, allocationMap: isOwner ? visibleAllocationMap : {}, allocationAdjustments: isOwner ? allocationAdjustments : [], period, finance, onBack: () => setView("dashboard") })));
}
(function() {
  const mount = document.getElementById("dacsPortalRoot");
  if (mount && !mount.__dacsMounted) {
    mount.__dacsMounted = true;
    ReactDOM.createRoot(mount).render(/* @__PURE__ */ React.createElement(PortalApp, null));
  }
})();
