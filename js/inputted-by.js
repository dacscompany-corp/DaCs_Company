// ════════════════════════════════════════════════════════════════════
// "Inputted By" label (0147) — who entered a record and when.
//
// The database stamps every new row with the signed-in account's full name and
// the time (supabase/migrations/0147_inputted_by.sql) and keeps it on every edit,
// so this file only DISPLAYS it. Nobody types a name; the browser never sends it
// (INPUTTED_FIELDS in js/supabase-config.js).
//
//   InputtedBy.text(doc)          → "Maria Santos · 22 Dec 2026, 3:42 PM" | "Not recorded"
//   InputtedBy.html(doc)          → one small line, for template strings
//   InputtedBy.mark(anchor, doc)  → puts (or refreshes) that line right after
//                                   `anchor` (an element or its id). A null doc — a
//                                   New form — removes it.
//
// A label only: no peso, so staff see it too. Times are Manila time.
// ════════════════════════════════════════════════════════════════════
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function toDate(v) {
        if (!v) return null;
        if (typeof v.toDate === 'function') v = v.toDate();
        const d = v instanceof Date ? v : new Date(v);
        return isNaN(d.getTime()) ? null : d;
    }

    function when(v) {
        const d = toDate(v);
        if (!d) return '';
        return d.toLocaleString('en-GB', {
            timeZone: 'Asia/Manila', day: 'numeric', month: 'short', year: 'numeric',
            hour: 'numeric', minute: '2-digit', hour12: true,
        }).replace(/\bam\b/, 'AM').replace(/\bpm\b/, 'PM');
    }

    // Saved before 0147, or by the system with no signed-in person.
    function known(doc) { return !!(doc && (doc.inputtedByName || doc.inputtedBy)); }

    function text(doc) {
        if (!known(doc)) return 'Not recorded';
        const name = doc.inputtedByName || 'Unknown user';
        const t = when(doc.inputtedAt);
        return t ? name + ' · ' + t : name;
    }

    function html(doc) {
        return '<div class="dacs-inputted-by" style="font-size:12px;color:#6b7280;margin:4px 0 0;line-height:1.4;">'
            + '<span style="font-weight:600;color:#4b5563;">Inputted By:</span> '
            + esc(text(doc)) + '</div>';
    }

    // where: 'after' (default) — right after `anchor`; 'prepend' — first thing inside it.
    function mark(anchor, doc, where) {
        const a = typeof anchor === 'string' ? document.getElementById(anchor) : anchor;
        if (!a || !a.parentNode) return;
        const inside = where === 'prepend';
        let el = inside ? a.querySelector(':scope > .dacs-inputted-by') : a.nextElementSibling;
        if (!el || !el.classList || !el.classList.contains('dacs-inputted-by')) el = null;
        if (!doc) { if (el) el.remove(); return; }
        const tmp = document.createElement('div');
        tmp.innerHTML = html(doc);
        const fresh = tmp.firstChild;
        if (inside) fresh.style.margin = '0 0 12px';
        if (el) el.replaceWith(fresh);
        else a.insertAdjacentElement(inside ? 'afterbegin' : 'afterend', fresh);
    }

    window.InputtedBy = { text, html, mark, when };
})();
