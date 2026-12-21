// ════════════════════════════════════════════════════════════════════
// ADD / EDIT EXPENSE — Option C look (form on the left, live summary on the right).
// Spec: docs/superpowers/specs/2026-12-15-add-expense-redesign-design.md (§9: Edit)
//
// A new look ON TOP of the old fields. Every input/select in #addExpenseModal and
// #editExpenseModal keeps its id, options and `required`, and stays what
// handleAddExpense / handleEditExpense read (js/expenses-module.js). This file only:
//   • draws tap buttons from those selects and writes the chosen value back
//     into them (firing `change`, so their own onchange code still runs);
//   • draws the summary from the fields.
// It never saves, never builds a payment and never reads a peso from anywhere
// but the form. A "How did you pay?" button writes <prefix>PaymentMethod only — a
// payment is recorded only from "Have you paid for it?" (<prefix>PaidNow).
// expenses-module.js calls AddExpenseUI.refresh() wherever it changes a form
// underneath (categories, opening, the paid-now setup) and AddExpenseUI.opened()
// when Edit opens on another expense; a reset is caught by the form's own event.
// ════════════════════════════════════════════════════════════════════
(function () {
    'use strict';

    // ── The pure half (tests/add-expense-ui.test.js runs it without a page) ──
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function num(v) {
        var n = parseFloat(String(v == null ? '' : v).replace(/,/g, ''));
        return isFinite(n) ? n : 0;
    }
    function peso(n) {
        var x = typeof n === 'number' ? n : parseFloat(n);
        if (!isFinite(x)) x = 0;
        var parts = Math.abs(x).toFixed(2).split('.');
        parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return (x < 0 ? '-₱' : '₱') + parts.join('.');
    }

    // The old "Paid with" list, as three rows of buttons. Every old value stays reachable.
    var METHOD_MAIN = [
        { label: 'Cash', value: 'Cash', key: 'Cash' },
        { label: 'GCash', value: 'GCash', key: 'GCash' },
        { label: 'Maya', value: 'Maya', key: 'Maya' },
        { label: 'Bank transfer', value: 'Bank Transfer', key: 'bank' },
        { label: 'Cheque', value: 'Cheque', key: 'Cheque' },
        { label: 'Other', value: 'Other', key: 'other' },
    ];
    var METHOD_BANK = [
        { label: 'BDO', value: 'BDO' },
        { label: 'BPI', value: 'BPI' },
        { label: 'Metrobank', value: 'Metrobank' },
        { label: 'Other bank', value: 'Bank Transfer' },
    ];
    var METHOD_OTHER = [
        { label: 'Lalamove', value: 'Lalamove' },
        { label: 'Credit card', value: 'Credit Card' },
        { label: 'Something else', value: 'Other' },
    ];
    var BANK_VALUES = ['Bank Transfer', 'BDO', 'BPI', 'Metrobank'];
    var OTHER_VALUES = ['Lalamove', 'Credit Card', 'Other'];

    function methodChoice(value) {
        var v = value || '';
        if (BANK_VALUES.indexOf(v) >= 0) return { main: 'bank', sub: v };
        if (OTHER_VALUES.indexOf(v) >= 0) return { main: 'other', sub: v };
        return { main: v, sub: '' };
    }
    function methodLabel(value) {
        var all = METHOD_MAIN.concat(METHOD_BANK, METHOD_OTHER);
        if (value === 'Bank Transfer') return 'Bank transfer';
        if (value === 'Other') return 'Other';
        for (var i = 0; i < all.length; i++) if (all[i].value === value) return all[i].label;
        return value || '';
    }

    // Category follows the old list's groups (_expCategoryOptionsHtml), on two tabs:
    // "Works" = the project's works ("Labor contract workers"), with an old value that
    // matches neither list ("Currently set"); "Added" = the categories added through
    // Edit list ("Custom categories"). Only one kind on this project: no tabs, one list.
    // `tab` is the tab the person opened; none yet = the tab holding the chosen one, else Works.
    function categoryTabs(options, current, tab) {
        var works = [], added = [], other = [];
        (options || []).forEach(function (o) {
            if (!o || o.value === '') return;
            var b = { value: o.value, label: o.label };
            if (o.group === 'Labor contract workers') works.push(b);
            else if (o.group === 'Custom categories' || !o.group) added.push(b);
            else other.push(b);
        });
        var has = function (list) { return list.some(function (b) { return b.value === current; }); };
        if (!works.length || !added.length) {
            var only = works.length ? works.concat(other) : added.concat(other);
            return { tabs: false, tab: works.length ? 'works' : 'added', list: only,
                     worksCount: works.length + (works.length ? other.length : 0), addedCount: added.length, elsewhere: '' };
        }
        works = works.concat(other);
        var t = tab === 'works' || tab === 'added' ? tab : (has(added) ? 'added' : 'works');
        var list = t === 'added' ? added : works;
        var rest = t === 'added' ? works : added;
        var away = current && !has(list) ? rest.filter(function (b) { return b.value === current; })[0] : null;
        return { tabs: true, tab: t, list: list, worksCount: works.length, addedCount: added.length,
                 elsewhere: away ? away.label : '' };
    }

    function keyOf(d) {
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function dateLabel(key, todayKey) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
        if (!m) return 'Not set';
        var plain = Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
        var t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayKey || '');
        if (t) {
            if (key === todayKey) return 'Today, ' + plain;
            // Local parts only (PH is UTC+8: toISOString would roll back a day).
            var y = keyOf(new Date(Number(t[1]), Number(t[2]) - 1, Number(t[3]) - 1));
            if (key === y) return 'Yesterday, ' + plain;
        }
        return plain;
    }
    function timeLabel(hhmm) {
        var m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
        if (!m) return '';
        var h = Number(m[1]);
        return ((h % 12) || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM');
    }
    function txt(v) { var s = String(v == null ? '' : v).trim(); return s || '—'; }

    // s = { item, category, qty, price, total, date, time, store, canBuy, paidNow,
    //       paidAmount, method, paidFrom, todayKey, photos,
    //       mode ('add' | 'edit'), locked (Edit: already paid), fullLabel (Edit: 'Paid the rest') }
    function summary(s) {
        var total = num(s.total), price = num(s.price), qty = num(s.qty);
        var edit = s.mode === 'edit';
        var how = methodLabel(s.method);
        var extra = [how, s.paidFrom].filter(Boolean).join(' · ');
        var tail = extra ? ' · ' + extra : '';
        var payment;
        if (!s.canBuy) payment = how || 'Not set';
        else if (edit && s.locked) payment = 'Already paid' + (how ? ' · ' + how : '');
        else if (s.paidNow === 'full') payment = (edit && s.fullLabel ? s.fullLabel : 'Paid in full') + tail;
        else if (s.paidNow === 'part') payment = (edit ? 'Paying ' + peso(num(s.paidAmount)) + ' now'
                                                       : 'Part paid ' + peso(num(s.paidAmount)) + ' of ' + peso(total)) + tail;
        else payment = edit ? 'No new payment' : 'Not paid yet';
        var bought = dateLabel(s.date, s.todayKey);
        if (s.date && timeLabel(s.time)) bought += ' · ' + timeLabel(s.time);
        var ready = {
            item: !!String(s.item || '').trim(),
            category: !!String(s.category || '').trim(),
            total: total > 0,
            date: !!s.date,
        };
        return {
            total: peso(total),
            perUnit: price > 0 ? (Math.round(qty * 1000) / 1000) + ' × ' + peso(price) : '',
            item: txt(s.item),
            category: txt(s.category),
            bought: bought,
            store: txt(s.store),
            payment: payment,
            photos: (s.photos || 0) + ' of 4 added',
            ready: ready,
            allReady: ready.item && ready.category && ready.total && ready.date,
        };
    }

    var UI = {
        num: num, peso: peso, methodChoice: methodChoice, methodLabel: methodLabel,
        METHOD_MAIN: METHOD_MAIN, METHOD_BANK: METHOD_BANK, METHOD_OTHER: METHOD_OTHER,
        categoryTabs: categoryTabs, dateLabel: dateLabel, summary: summary,
        refresh: function () {}, opened: function () {}, init: function () {},
    };
    window.AddExpenseUI = UI;
    if (typeof document === 'undefined') return;

    // ── The page half ───────────────────────────────────────────────────
    // One entry per pop-up: k = prefix of this file's own ids, p = prefix of the old field ids.
    var FORMS = [
        { k: 'aec', p: 'exp', modal: 'addExpenseModal', form: 'addExpenseForm', mode: 'add',
          person: 'expPaidPersonRow', storeWrap: 'aecStoreWrap', syncStore: true, pending: 'expPendingBox' },
        { k: 'eec', p: 'editExp', modal: 'editExpenseModal', form: 'editExpenseForm', mode: 'edit',
          person: 'editExpPaidPersonWrap', storeWrap: 'editExpSupplierWrap', syncStore: false, pending: null },
    ];
    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function shown(el) { return !!el && el.style.display !== 'none'; }
    function locked(f) { return !!f.pending && shown($(f.pending)); }
    function todayKey() { return keyOf(new Date()); }
    function field(f, name) { return $(f.p + name); }

    // Writes a value into one of the old selects and lets its own onchange run.
    function setSelect(id, value) {
        var sel = $(id);
        if (!sel || sel.disabled) return;
        sel.value = value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // "How did you pay?" — the way of paying only, never whether it was paid.
    function pickMethod(f, value) {
        setSelect(f.p + 'PaymentMethod', value);
    }

    // A row of buttons. One made while Add is locked by a pending save is locked with it
    // (the lock re-enables only what it marked); `off` disables them for good (Edit: already paid).
    function chips(f, box, items, chosen, onPick, cls, off) {
        if (!box) return;
        var lock = locked(f);
        box.innerHTML = items.map(function (b, i) {
            var on = b.on !== undefined ? b.on : b.value === chosen;
            return '<button type="button" class="aec-chip' + (cls ? ' ' + cls : '') + (b.cls ? ' ' + b.cls : '') + (on ? ' is-on' : '') +
                '" data-i="' + i + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
                (off ? ' disabled' : lock ? ' disabled data-pending-lock="1"' : '') + '>' + esc(b.label) + '</button>';
        }).join('');
        Array.prototype.forEach.call(box.querySelectorAll('button'), function (btn) {
            btn.addEventListener('click', function () { onPick(items[Number(btn.dataset.i)]); });
        });
    }
    function optionsOf(sel) {
        return sel ? Array.prototype.map.call(sel.options, function (o) {
            var g = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '';
            return { value: o.value, label: o.textContent, group: g };
        }) : [];
    }

    // The category list: one row per category, like a radio list, in a short box that
    // scrolls inside itself. Rows lock with a pending save exactly as the buttons do.
    function catRows(f, box, items, chosen, onPick) {
        var lock = locked(f);
        box.innerHTML = items.map(function (b, i) {
            var on = b.value === chosen;
            return '<button type="button" class="aec-catrow' + (on ? ' is-on' : '') + '" role="radio" data-i="' + i +
                '" aria-checked="' + (on ? 'true' : 'false') + '"' + (lock ? ' disabled data-pending-lock="1"' : '') + '>' +
                esc(b.label) + '</button>';
        }).join('');
        Array.prototype.forEach.call(box.querySelectorAll('button'), function (btn) {
            btn.addEventListener('click', function () { onPick(items[Number(btn.dataset.i)]); });
        });
    }
    function setTab(btn, name, count, on) {
        if (!btn) return;
        btn.textContent = name + ' (' + count + ')';
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    function drawCategories(f) {
        var sel = field(f, 'Category'), box = $(f.k + 'CatList');
        if (!sel || !box) return;
        var opts = optionsOf(sel);
        var r = categoryTabs(opts, sel.value, f.catTab);
        // A category just added through Edit list: open the Added tab, where it is.
        if (r.tabs && r.tab !== 'added' && f.addedSeen > 0 && r.addedCount > f.addedSeen) {
            f.catTab = 'added';
            r = categoryTabs(opts, sel.value, 'added');
        }
        f.addedSeen = r.addedCount;
        var tabs = $(f.k + 'CatTabs');
        if (tabs) tabs.style.display = r.tabs ? '' : 'none';
        setTab($(f.k + 'CatTabWorks'), 'Works', r.worksCount, r.tab === 'works');
        setTab($(f.k + 'CatTabAdded'), 'Added', r.addedCount, r.tab === 'added');
        var top = f.catShown === r.tab ? box.scrollTop : 0;
        catRows(f, box, r.list, sel.value, function (b) { setSelect(sel.id, b.value); });
        box.style.display = r.list.length ? '' : 'none';
        box.scrollTop = top;
        // Keep the chosen row in view when the list opens on it.
        var on = box.querySelector('.is-on');
        if (on && f.catShown !== r.tab && (on.offsetTop < box.scrollTop || on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight)) {
            box.scrollTop = Math.max(0, on.offsetTop - 6);
        }
        f.catShown = r.tab;
        var away = $(f.k + 'CatElse');
        if (away) {
            away.style.display = r.elsewhere ? '' : 'none';
            away.textContent = r.elsewhere ? 'Chosen: ' + r.elsewhere + ' — on the ' + (r.tab === 'added' ? 'Works' : 'Added') + ' tab' : '';
        }
        var empty = $(f.k + 'CatEmpty');
        if (empty) empty.style.display = r.list.length ? 'none' : '';
    }

    function drawMethod(f) {
        var sel = field(f, 'PaymentMethod');
        if (!sel) return;
        var c = methodChoice(sel.value);
        chips(f, $(f.k + 'MethodChips'), METHOD_MAIN.map(function (b) {
            return { label: b.label, value: b.value, key: b.key, on: c.main === b.key };
        }), null, function (b) {
            // Tap the chosen one again to clear it ("Not sure yet").
            pickMethod(f, methodChoice(sel.value).main === b.key ? '' : b.value);
        });
        var sub = $(f.k + 'MethodSub');
        if (!sub) return;
        var rows = c.main === 'bank' ? METHOD_BANK : c.main === 'other' ? METHOD_OTHER : null;
        sub.style.display = rows ? '' : 'none';
        var lbl = $(f.k + 'MethodSubLbl');
        if (lbl) lbl.textContent = c.main === 'bank' ? 'Which bank?' : 'What kind?';
        if (rows) chips(f, $(f.k + 'MethodSubChips'), rows, sel.value, function (b) { pickMethod(f, b.value); }, 'aec-chip-sm');
    }

    function shortFrom(label) { return String(label || '').replace(/\s*\(paid directly\)\s*$/i, ''); }
    function fullText(sel) {
        var o = sel && sel.querySelector('option[value="full"]');
        return o && /rest/i.test(o.textContent) ? 'Paid the rest' : 'Paid in full';
    }
    function drawPaid(f) {
        var sel = field(f, 'PaidNow');
        if (sel) chips(f, $(f.k + 'PaidChips'), [
            { label: 'Not yet', value: 'none' },
            { label: fullText(sel) === 'Paid the rest' ? 'Yes, the rest' : 'Yes, in full', value: 'full' },
            { label: 'Part only (deposit)', value: 'part' },
        ], sel.value || 'none', function (b) { setSelect(sel.id, b.value); }, 'aec-chip-lg', sel.disabled);
        var from = field(f, 'PaidFrom');
        if (from) chips(f, $(f.k + 'FromChips'), optionsOf(from).map(function (o) {
            return { label: shortFrom(o.label), value: o.value };
        }), from.value, function (b) { setSelect(from.id, b.value); });
        var who = field(f, 'PaidPerson');
        if (who) chips(f, $(f.k + 'PersonChips'), optionsOf(who), who.value, function (b) { setSelect(who.id, b.value); });
    }

    function paidFromText(f) {
        var from = field(f, 'PaidFrom');
        if (!from || !from.value) return '';
        var o = from.options[from.selectedIndex];
        var t = shortFrom(o ? o.textContent : '');
        var who = field(f, 'PaidPerson');
        if (shown($(f.person)) && who && who.selectedIndex >= 0) t += ' (' + who.options[who.selectedIndex].textContent + ')';
        return t;
    }
    // A tile holds a photo when it shows one (Edit: already stored, or newly picked).
    function photoCount(f) {
        return document.querySelectorAll('#' + f.modal + ' .doc-upload.attached').length;
    }

    function drawSummary(f) {
        var val = function (name) { var el = field(f, name); return el ? el.value : ''; };
        var canBuy = shown(field(f, 'PaidNowWrap'));
        var paidSel = field(f, 'PaidNow');
        var isLocked = !!(paidSel && paidSel.disabled);
        var paying = canBuy && !isLocked && (val('PaidNow') === 'full' || val('PaidNow') === 'part');
        var catSel = field(f, 'Category');
        var catText = catSel && catSel.value && catSel.selectedIndex >= 0 ? catSel.options[catSel.selectedIndex].textContent : '';
        var s = summary({
            item: val('Name'), category: catText, qty: val('Qty'), price: val('UnitCost'),
            total: val('Amount'), date: val('Date'), time: val('Time'), store: val('Supplier'),
            canBuy: canBuy, paidNow: val('PaidNow') || 'none', paidAmount: val('PaidAmount'),
            method: val('PaymentMethod'), paidFrom: paying ? paidFromText(f) : '', todayKey: todayKey(),
            photos: photoCount(f), mode: f.mode, locked: isLocked, fullLabel: fullText(paidSel),
        });
        var put = function (id, t) { var el = $(f.k + id); if (el) el.textContent = t; };
        put('SumTotal', s.total);
        put('BarTotal', s.total);
        put('SumUnit', s.perUnit);
        put('SumItem', s.item);
        put('SumCat', s.category);
        put('SumDate', s.bought);
        put('SumStore', s.store);
        put('SumPay', s.payment);
        put('SumPhotos', s.photos);
        var pay = $(f.k + 'SumPay');
        var tone = !canBuy ? '' : isLocked ? 'full' : (val('PaidNow') || 'none');
        if (pay) pay.className = 'aec-pay' + (tone ? ' aec-pay-' + tone : '');
        var storeRow = $(f.k + 'SumStoreRow');
        if (storeRow) storeRow.style.display = shown($(f.storeWrap)) ? '' : 'none';
        ['item', 'category', 'total', 'date'].forEach(function (k) {
            var li = $(f.k + 'Chk-' + k);
            if (li) li.classList.toggle('is-done', !!s.ready[k]);
        });
        var box = $(f.k + 'Ready');
        if (box) box.classList.toggle('is-all', s.allReady);
    }

    // Add: tiles look added only when they hold a photo (a reset clears the files).
    function syncTiles(f) {
        Array.prototype.forEach.call(document.querySelectorAll('#' + f.modal + ' .doc-upload input[type="file"]'), function (inp) {
            if (inp.files && inp.files.length) return;
            var st = $(inp.dataset.stateId);
            if (st) st.textContent = 'Tap to attach';
            if (inp.parentElement) inp.parentElement.classList.remove('attached');
        });
    }

    function syncWrappers(f) {
        // Add's Store: owner accounts and Buyer staff only — shown and hidden with "Have you paid?".
        // (Edit's Store is shown by openEditExpenseModal itself.)
        var store = $(f.storeWrap);
        if (f.syncStore && store) store.style.display = shown(field(f, 'PaidNowWrap')) ? '' : 'none';
        showTime(f, false);
    }
    // The time box: shown when it holds a time; `fresh` (a newly opened Edit) also hides an empty one.
    function showTime(f, fresh) {
        var time = field(f, 'Time'), tw = $(f.k + 'TimeWrap'), add = $(f.k + 'AddTime');
        if (!time || !tw || !add) return;
        var on = !!time.value || (!fresh && shown(tw));
        tw.style.display = on ? '' : 'none';
        add.style.display = on ? 'none' : '';
    }

    function draw(f) {
        if (!$(f.modal)) return;
        syncWrappers(f);
        drawCategories(f);
        drawMethod(f);
        drawPaid(f);
        drawSummary(f);
    }
    function refresh() { FORMS.forEach(draw); }
    // Edit opened on another expense: open on the tab holding its category, no empty time box.
    function opened(modalId) {
        FORMS.forEach(function (f) {
            if (f.modal !== modalId) return;
            f.catTab = null; f.catShown = null;
            showTime(f, true);
            draw(f);
        });
    }

    function step(f, by) {
        var q = field(f, 'Qty');
        if (!q || q.disabled) return;
        var v = num(q.value) || 0;
        var next = by < 0 ? (v > 1 ? Math.max(1, v - 1) : v) : v + 1;
        q.value = String(Math.round(next * 1000) / 1000);
        q.dispatchEvent(new Event('input', { bubbles: true }));
        q.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function wire(f) {
        var form = $(f.form);
        if (!form || f.wired) return;
        f.wired = true;
        // The selects behind the buttons stay focusable (a required one must be able to
        // show the browser's "please select" bubble) but are skipped by Tab.
        ['Category', 'PaymentMethod', 'PaidNow', 'PaidFrom', 'PaidPerson', 'PaidHow'].forEach(function (name) {
            var el = field(f, name); if (el) el.tabIndex = -1;
        });
        var redraw = function (e) {
            var id = e && e.target && e.target.id;
            if (id === f.p + 'Category') drawCategories(f);
            if (id === f.p + 'PaymentMethod') drawMethod(f);
            if (id === f.p + 'PaidNow' || id === f.p + 'PaidFrom' || id === f.p + 'PaidPerson') drawPaid(f);
            drawSummary(f);
        };
        form.addEventListener('input', redraw);
        form.addEventListener('change', function (e) {
            var t = e.target;
            if (t && t.type === 'file') setTimeout(function () { drawSummary(f); }, 0);
            redraw(e);
        });
        form.addEventListener('reset', function () {
            setTimeout(function () {
                f.catTab = null; f.catShown = null;
                showTime(f, true);
                syncTiles(f);
                draw(f);
            }, 0);
        });
        [['CatTabWorks', 'works'], ['CatTabAdded', 'added']].forEach(function (t) {
            var btn = $(f.k + t[0]);
            if (btn) btn.addEventListener('click', function () { f.catTab = t[1]; drawCategories(f); });
        });
        var minus = $(f.k + 'QtyMinus'), plus = $(f.k + 'QtyPlus');
        if (minus) minus.addEventListener('click', function () { step(f, -1); });
        if (plus) plus.addEventListener('click', function () { step(f, 1); });
        var add = $(f.k + 'AddTime');
        if (add) add.addEventListener('click', function () {
            var tw = $(f.k + 'TimeWrap');
            if (tw) tw.style.display = '';
            add.style.display = 'none';
            var t = field(f, 'Time'); if (t) t.focus();
        });
        draw(f);
    }
    function init() { FORMS.forEach(wire); }

    UI.refresh = refresh;
    UI.opened = opened;
    UI.init = init;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
