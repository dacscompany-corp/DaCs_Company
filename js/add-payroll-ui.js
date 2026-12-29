// ════════════════════════════════════════════════════════════════════
// ADD / EDIT PAYROLL — plain questions on the left, a live pay slip on the right.
// Spec: docs/superpowers/specs/2026-12-24-add-payroll-redesign-design.md
//
// A new look ON TOP of the old fields, like js/add-expense-ui.js. Every input/select in
// #addPayrollModal and #editPayrollModal keeps its id and stays what handleAddPayroll /
// handleEditPayroll read (js/expenses-module.js). This file only:
//   • draws the worker's jobs from the contract picker (the hidden payContractPick boxes /
//     #editPayContract) and writes each tick back into it, firing `change`;
//   • draws the tap buttons, the pay slip and the checklist from the fields;
//   • says what is missing (ready), which the two saves ask first.
// It never saves and reads no table. The split between jobs, what a job still owes and
// Labor-or-Overhead come from expenses-module.js, so the slip cannot disagree with the save.
// STAFF never learn a contract's total: no bar, balance, "Fully paid" or over-cap note —
// a note that appears while typing would let the balance be found by trying amounts.
// ════════════════════════════════════════════════════════════════════
(function () {
    'use strict';

    // ── The pure half (tests/add-payroll-ui.test.js runs it without a page) ──
    var AE = window.AddExpenseUI;   // peso, num, dateLabel: one format for both pop-ups
    var peso = AE.peso, num = AE.num;
    var METHODS = { cash: 'Cash', gcash: 'GCash', bank_transfer: 'Bank transfer', cheque: 'Cheque' };

    function key(name) { return String(name == null ? '' : name).trim().replace(/\s+/g, ' ').toLowerCase(); }
    function pad(n) { return String(n).padStart(2, '0'); }
    function dayKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

    // The day a payment counts as recent: its payment day, else the day it was entered.
    function rowDay(p) {
        if (p.paymentDate) return String(p.paymentDate).slice(0, 10);
        var v = p.createdAt;
        if (v && typeof v.toDate === 'function') v = v.toDate();
        var d = v ? new Date(v) : null;
        return d && !isNaN(d.getTime()) ? dayKey(d) : '';
    }

    // Everyone seen on this project, once each: last paid first, then those with only a contract.
    function people(payroll, contracts) {
        var by = {};
        (payroll || []).slice().sort(function (a, b) { return rowDay(b).localeCompare(rowDay(a)); }).forEach(function (p) {
            var k = key(p.workerName);
            if (!k) return;
            if (!by[k]) by[k] = { name: String(p.workerName).trim(), key: k, role: '', last: rowDay(p) || '0' };
            if (!by[k].role && p.role) by[k].role = String(p.role).trim();
        });
        (contracts || []).forEach(function (c) {
            var k = key(c.workerName);
            if (!k) return;
            if (!by[k]) by[k] = { name: String(c.workerName).trim(), key: k, role: '', last: '' };
            if (!by[k].role && c.trade) by[k].role = String(c.trade).trim();
        });
        return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) {
            return b.last.localeCompare(a.last) || a.name.localeCompare(b.name);
        });
    }

    // The names to tap under the name box.
    function suggest(list, typed) {
        var t = key(typed);
        var names = function (a, n) { return a.slice(0, n).map(function (p) { return p.name; }); };
        if (!t) {
            var paid = list.filter(function (p) { return p.last; });
            if (paid.length) return { known: false, label: 'Paid recently', names: names(paid, 4) };
            return { known: false, label: list.length ? 'On this project' : '', names: names(list, 4) };
        }
        if (list.some(function (p) { return p.key === t; })) return { known: true, label: '', names: [] };
        var hits = list.filter(function (p) { return p.key.indexOf(t) >= 0; });
        return hits.length ? { known: false, label: 'Is it', names: names(hits, 6) }
                           : { known: false, label: 'New name. It will be saved with this entry.', names: [] };
    }

    // A worker's own contracts: the same typed name, plus every contract linked to the same
    // WorkMate account as one of those (Linked Labor, 0113).
    function ownIds(contracts, name) {
        var k = key(name);
        if (!k) return [];
        var accounts = {};
        contracts.forEach(function (c) { if (c.workerId && key(c.workerName) === k) accounts[c.workerId] = true; });
        return contracts.filter(function (c) { return key(c.workerName) === k || (c.workerId && accounts[c.workerId]); })
            .map(function (c) { return c.id; });
    }

    function jobTitle(c) {
        var n = Array.isArray(c.works) ? c.works.filter(function (w) {
            return String(typeof w === 'string' ? w : ((w && w.name) || '')).trim();
        }).length : 0;
        return (c.scope || 'Job') + (n ? ' (' + n + ' works)' : '');
    }

    // The rows of "Which job is it for?": this worker's jobs, anything ticked, and the rest on request.
    function jobs(o) {
        var own = ownIds(o.contracts, o.name);
        var rows = [], rest = [];
        o.contracts.forEach(function (c) {
            var mine = own.indexOf(c.id) >= 0, on = o.picks.indexOf(c.id) >= 0;
            if (!mine && !on && !o.others) return;
            var st = o.stats(c), sub = [], tag = String(o.tagOf(c) || '').replace(/^\s*·\s*/, '');
            if (!mine) sub.push((c.workerName || 'Worker') + (tag ? ' ' + tag : ''));
            else if (tag) sub.push(tag);
            if (st.daily) sub.push('Daily pay job');
            if (c.category === 'outsource') sub.push('Out Source');
            if (c.endedAt) sub.push('Ended');
            var r = { id: c.id, title: jobTitle(c), sub: sub.join(', '), on: on, pct: null, right: '', rightSub: '' };
            if (st.daily) { r.right = peso(st.paid); r.rightSub = 'paid so far'; }
            else if (!o.staff && !(st.agreed > 0)) { r.right = 'No amount set'; r.rightSub = st.paid > 0 ? peso(st.paid) + ' paid so far' : ''; }
            else if (!o.staff) {
                r.pct = Math.max(0, Math.min(100, Math.round(st.paid / st.agreed * 100)));
                r.right = st.remaining > 0 ? peso(st.remaining) + ' left' : 'Fully paid';
                r.rightSub = st.remaining < 0 ? peso(-st.remaining) + ' over' : 'of ' + peso(st.agreed);
            }
            (mine ? rows : rest).push(r);
        });
        return { rows: rows.concat(rest), ownCount: own.length, otherCount: o.contracts.length - own.length };
    }

    // Regular pay ticks itself only for a worker with no contract job — and never in place of a job
    // that had been ticked (`dropped`): then the person says which. regular: null = not touched.
    function regularOn(o) {
        if (!o.applies || !key(o.name) || o.picks.length) return false;
        if (o.regular !== null) return o.regular;
        return o.ownCount === 0 && !o.dropped;
    }

    function overBy(l) { return l.capped ? l.amount - Math.max(0, l.left) : 0; }
    function over(lines, staff) {
        if (staff) return '';
        var by = lines.reduce(function (t, l) { return t + (overBy(l) > 0.004 ? overBy(l) : 0); }, 0);
        return by > 0 ? 'This is ' + peso(by) + ' more than what is left on the job. You can still save it.' : '';
    }

    // s = { mode, type, overhead, name, amount, method, from, who, whoName, date, dayOther, todayKey,
    //       picks, part, regularOn, lines: [{ title, amount, left, capped }], staff }
    function slip(s) {
        var gov = s.type === 'liability';
        var petty = s.from === 'mine' || s.from === 'petty_cash';
        var lines = s.lines.length ? s.lines.map(function (l) {
            return { title: l.title,
                     sub: !s.staff && l.capped && overBy(l) <= 0.004 ? peso(l.left - l.amount) + ' left after this' : '',
                     amount: s.lines.length > 1 ? peso(l.amount) : '' };
        }) : [{ title: gov ? 'Government contribution' : s.overhead ? 'Office or supervision'
                         : s.regularOn ? 'Regular pay' : 'No job picked yet', sub: '', amount: '' }];

        var checks = [{ key: 'name', label: 'Worker’s name', done: !!key(s.name) }];
        if (!s.overhead) checks.push({ key: 'job', label: 'Which job', done: !!key(s.name) && (s.picks.length > 0 || s.regularOn) });
        if (!s.overhead && s.picks.length) checks.push({ key: 'part', label: 'Which part of the job', done: !!s.part });
        checks.push({ key: 'amount', label: 'Amount', done: s.amount > 0 });
        checks.push({ key: 'how', label: 'How you paid', done: !!s.method });
        if (s.from === 'petty_cash') checks.push({ key: 'whose', label: 'Whose petty cash', done: !!s.who });
        if (petty || s.dayOther) checks.push({ key: 'date', label: 'Date', done: !!s.date });
        var todo = checks.filter(function (c) { return !c.done; }).length;

        var how = METHODS[s.method] || 'Not picked yet';
        if (s.from === 'mine') how += ', my petty cash';
        if (s.from === 'petty_cash') how += ', petty cash' + (s.whoName ? ' of ' + s.whoName : '');
        return {
            lead: gov ? 'Contribution for' : s.mode === 'edit' ? 'You paid' : 'You are paying',
            name: String(s.name || '').trim() || 'No name yet',
            amount: peso(s.amount),
            lines: lines,
            how: how,
            date: s.dayOther && !s.date ? 'Not picked yet' : AE.dateLabel(s.date, s.todayKey),
            count: s.overhead ? 'Overhead' : 'Labor',
            checks: checks,
            todo: todo,
            title: todo ? todo + ' more to fill in' : 'Ready to save',
        };
    }

    var UI = {
        key: key, people: people, suggest: suggest, ownIds: ownIds, jobs: jobs, regularOn: regularOn, over: over, slip: slip,
        refresh: function () {}, opened: function () {}, ready: function () { return true; },
    };
    window.AddPayrollUI = UI;
    if (typeof document === 'undefined') return;

    // ── The page half ───────────────────────────────────────────────────
    // One entry per pop-up: p = prefix of the old field ids, k = prefix of this file's own ids.
    // many: Add may tick several jobs; Edit has one (a payroll row is one contract's drawdown).
    var FORMS = [
        { mode: 'add', modal: 'addPayrollModal', form: 'addPayrollForm', p: 'pay', k: 'apx', many: true, day: 'payDate', photo: 'payReceipt' },
        { mode: 'edit', modal: 'editPayrollModal', form: 'editPayrollForm', p: 'editPay', k: 'epx', many: false, day: 'epxDay', photo: 'editPayReceiptInput' },
    ];
    function $(id) { return document.getElementById(id); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function field(f, name) { return $(f.p + name); }
    function mine(f, name) { return $(f.k + name); }
    function val(f, name) { var el = field(f, name); return el ? el.value : ''; }
    function put(f, name, t) { var el = mine(f, name); if (el && el.textContent !== t) el.textContent = t; }
    function show(el, on) { if (el) el.style.display = on ? '' : 'none'; }
    function each(list, fn) { Array.prototype.forEach.call(list, fn); }
    function fire(el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); }
    function radio(f, name) {
        var el = document.querySelector('input[name="' + f.p + name + '"]:checked');
        return el ? el.value : 'direct';
    }
    function isStaff() { return window.currentUserRole === 'staff'; }
    function today() { return dayKey(new Date()); }
    function yesterday() { var n = new Date(); return dayKey(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1)); }

    // Both kinds, in the picker's own order (expenses-module.js, lcPopulatePayrollPicker).
    function contracts() { return window.lcLaborOnly ? window.lcLaborOnly().concat(window.lcOutsourceOnly()) : []; }
    function payroll() { return typeof expPayroll !== 'undefined' && Array.isArray(expPayroll) ? expPayroll : []; }
    function tagOf(c) { return window.LinkedLabor ? window.LinkedLabor.tagOf(c) : ''; }

    // ── reading and writing the old fields ──
    function boxes() { return document.querySelectorAll('input[name="payContractPick"]'); }
    function picksOf(f) {
        if (f.many) return window.lcCheckedContractIds();
        return [val(f, 'Contract')].filter(Boolean);
    }
    function setBox(cb, on) { if (cb.checked !== on) { cb.checked = on; fire(cb, 'change'); } }
    function untickAll() { each(boxes(), function (cb) { setBox(cb, false); }); }
    function pickJob(f, id) {
        if (!f.many) { var sel = field(f, 'Contract'); sel.value = id; fire(sel, 'change'); return; }
        var cb = null;
        each(boxes(), function (b) { if (b.value === id) cb = b; });
        if (!cb) return;
        // A daily job is paid on its own: tapping across that line swaps the picks, it never mixes them.
        if (cb.disabled) untickAll();
        setBox(cb, !cb.checked);
        f.regular = null;
    }
    function pickRegular(f, isOn) {
        if (!f.many) { pickJob(f, ''); return; }
        if (!isOn) untickAll();
        f.regular = !isOn;
    }

    // No job ticked: "Which part of the job?" is off the screen, and its answer goes with it.
    // Kept, it would answer the question for the next worker or job.
    function clearPart(f) {
        if (f.many) window.payResetMilestone();
        else window.editPayMileFromValue('');
    }

    // Add's date box is the field itself. Edit's field holds the saved value (it may carry a time),
    // so the day box beside it changes it only when another day is picked.
    function readDay(f) { return val(f, 'Date').slice(0, 10); }
    function setDay(f, day) {
        var el = field(f, 'Date');
        if (!el || day === readDay(f)) return;
        el.value = !f.many && f.savedDate && day === f.savedDate.slice(0, 10) ? f.savedDate : day;
    }
    function pickDay(f, which) {
        var now = dayOn(f);
        if (now === which) { f.dayOther = false; setDay(f, ''); return; }
        f.dayOther = which === 'other';
        setDay(f, which === 'today' ? today() : which === 'yesterday' ? yesterday() : '');
        if (f.dayOther) {
            draw(f);
            try { $(f.day).focus(); $(f.day).showPicker(); } catch (e) { /* the box is there to tap */ }
        }
    }
    function dayOn(f) {
        var d = readDay(f);
        if (f.dayOther) return 'other';
        return !d ? '' : d === today() ? 'today' : d === yesterday() ? 'yesterday' : 'other';
    }
    function pickFrom(f, v) {
        var sel = field(f, 'PaidFrom'), who = field(f, 'PaidPerson');
        if (!sel || sel.value === v) return;
        sel.value = v;
        // Several people hold petty cash: nobody is picked for them.
        if (v === 'petty_cash' && who && who.options.length > 1) who.selectedIndex = -1;
        fire(sel, 'change');
    }

    // A new name: untick the old worker's jobs, and fill in the work of someone known.
    function nameChanged(f) {
        var name = val(f, 'WorkerName'), was = f.name || '';
        f.name = name;
        if (key(name) === key(was)) return;
        if (f.many) {
            var now = ownIds(contracts(), name);
            var gone = ownIds(contracts(), was).filter(function (id) { return now.indexOf(id) < 0; });
            each(boxes(), function (cb) { if (gone.indexOf(cb.value) >= 0) setBox(cb, false); });
            f.regular = null;
        }
        var role = field(f, 'Role');
        var known = people(payroll(), contracts()).filter(function (p) { return p.key === key(name); })[0];
        if (!role) return;
        var ours = f.autoRole && role.value === f.autoRole;   // filled in by this, not typed
        if (known && known.role && (!role.value.trim() || ours)) { role.value = known.role; f.autoRole = known.role; }
        else if (ours) { role.value = ''; f.autoRole = null; }
    }

    // ── drawing ──
    // Replaces a box's buttons only when they changed, and keeps the keyboard where it was.
    function paint(box, html) {
        if (!box || box._html === html) return;
        var a = document.activeElement, at = a && box.contains(a) ? a.getAttribute('data-id') : null;
        box.innerHTML = html;
        box._html = html;
        if (at !== null) each(box.querySelectorAll('[data-id]'), function (b) { if (b.getAttribute('data-id') === at) b.focus(); });
    }
    function press(btn, on) { btn.classList.toggle('is-on', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    function chip(act, id, label, on) {
        return '<button type="button" class="apx-chip' + (on ? ' is-on' : '') + '" data-act="' + act + '" data-id="' + esc(id) + '"' +
            (on === null ? '' : ' aria-pressed="' + (on ? 'true' : 'false') + '"') + '>' + esc(label) + '</button>';
    }
    function jobRow(f, r, act) {
        return '<button type="button" class="apx-job' + (r.on ? ' is-on' : '') + '" role="' + (f.many ? 'checkbox' : 'radio') +
            '" aria-checked="' + (r.on ? 'true' : 'false') + '" data-act="' + act + '" data-id="' + esc(r.id) + '">' +
            '<span class="apx-tick" aria-hidden="true"></span><span class="apx-job-main"><span class="apx-job-t">' + esc(r.title) + '</span>' +
            (r.sub ? '<span class="apx-job-s">' + esc(r.sub) + '</span>' : '') +
            (r.pct === null ? '' : '<span class="apx-bar" aria-hidden="true"><i style="width:' + r.pct + '%"></i></span>') + '</span>' +
            (r.right ? '<span class="apx-job-r"><b>' + esc(r.right) + '</b>' + (r.rightSub ? '<span>' + esc(r.rightSub) + '</span>' : '') + '</span>' : '') +
            '</button>';
    }

    function drawJobs(f, st) {
        var o = { contracts: contracts(), name: st.name, picks: st.picks, others: f.others, staff: st.staff, stats: window.lcStats, tagOf: tagOf };
        var r = jobs(o), hasName = !!key(st.name);
        put(f, 'JobHelp', !hasName ? 'Put the name first. Their jobs will show here.'
            : !r.ownCount ? 'No contract job under this name.'
            : f.many ? 'Tick one, or more than one to share the payment.' : 'Tap the job this payment was for.');
        var showList = hasName || st.picks.length > 0;
        show(mine(f, 'Jobs'), showList);
        if (showList) paint(mine(f, 'Jobs'), r.rows.map(function (x) { return jobRow(f, x, 'job'); }).join('') +
            jobRow(f, { id: '', title: 'Regular pay', sub: 'Not part of a contract (pakyaw) job', on: st.regularOn, pct: null, right: '' }, 'regular'));
        var link = mine(f, 'Others');
        show(link, showList && r.otherCount > 0);
        if (link) { link.textContent = f.others ? 'Hide other workers’ jobs' : 'Show other workers’ jobs'; link.setAttribute('aria-expanded', f.others ? 'true' : 'false'); }
    }

    // How the payment falls on the ticked jobs — expenses-module.js's own split.
    function linesOf(f, picks, amount) {
        var all = contracts();
        var alloc = f.many ? window.lcAllocateAcrossContracts(picks, amount) : [];
        return picks.map(function (id) {
            var c = all.filter(function (x) { return x.id === id; })[0];
            if (!c) return null;
            var a = alloc.filter(function (x) { return x.contractId === id; })[0];
            var st = window.lcStats(c);
            // Edit: what the job owed before this payment, so its own old amount is not counted twice.
            var left = f.many ? st.remaining
                : st.agreed - window.lcPaid(id, typeof _editingPayrollId !== 'undefined' ? _editingPayrollId : null);
            return { title: jobTitle(c), amount: f.many ? (a ? a.amount : 0) : amount, left: left, capped: !st.daily && st.agreed > 0 };
        }).filter(Boolean);
    }

    function stateOf(f) {
        var type = radio(f, 'LaborType'), name = val(f, 'WorkerName'), picks = picksOf(f), amount = num(val(f, 'Total'));
        var overhead = window.lcIsOverheadPay(type, radio(f, 'LiabilityFor'));
        if (picks.length) f.hadPicks = true;
        var from = field(f, 'PaidFrom'), who = field(f, 'PaidPerson');
        var offered = !!from && from.dataset.shown === '1';
        var whoOpt = who && who.selectedIndex >= 0 ? who.options[who.selectedIndex] : null;
        return {
            mode: f.mode, type: type, overhead: overhead, name: name, amount: amount, method: val(f, 'Method'),
            from: offered ? from.value : 'company', who: whoOpt ? whoOpt.value : '', whoName: whoOpt ? whoOpt.textContent : '',
            date: readDay(f), dayOther: dayOn(f) === 'other', todayKey: today(), picks: picks,
            part: val(f, 'Milestone'), staff: isStaff(),
            regularOn: f.many ? regularOn({ applies: !overhead, name: name, picks: picks, ownCount: ownIds(contracts(), name).length,
                                            regular: f.regular, dropped: f.hadPicks })
                              : !overhead && !picks.length,
            lines: linesOf(f, picks, amount),
        };
    }

    function draw(f) {
        var form = $(f.form);
        if (!form || !f.wired) return;
        if (!picksOf(f).length && val(f, 'Milestone')) clearPart(f);
        var st = f.st = stateOf(f), s = slip(st), gov = st.type === 'liability';

        put(f, 'NameQ', gov ? 'Which worker is it for?' : f.nameQ);
        var names = suggest(people(payroll(), contracts()), st.name);
        show(mine(f, 'People'), !names.known && !!names.label);
        paint(mine(f, 'People'), '<span class="apx-lead">' + esc(names.label) + '</span>' +
            names.names.map(function (n) { return chip('name', n, n, null); }).join(''));

        drawJobs(f, st);
        each(field(f, 'MilestoneRow').querySelectorAll('.apr-mile'), function (b) { b.setAttribute('aria-pressed', b.classList.contains('on') ? 'true' : 'false'); });

        var note = over(st.lines, st.staff);
        put(f, 'Over', note);
        show(mine(f, 'Over'), !!note);

        each(form.querySelectorAll('[data-method]'), function (b) { press(b, b.getAttribute('data-method') === st.method); });
        each(form.querySelectorAll('[data-day]'), function (b) { press(b, b.getAttribute('data-day') === dayOn(f)); });
        show(mine(f, 'DayBox'), st.dayOther);
        if (f.mode === 'add' && window.YearView) window.YearView.dateHint(f.day, f.k + 'DayBox');
        if (!f.many && $(f.day).value !== st.date) $(f.day).value = st.date;
        put(f, 'DayHint', st.from === 'company' ? 'optional' : 'needed');

        var from = field(f, 'PaidFrom'), who = field(f, 'PaidPerson');
        paint(mine(f, 'From'), Array.prototype.map.call(from ? from.options : [], function (o) {
            return chip('from', o.value, o.textContent.replace(/\s*\(paid directly\)\s*$/i, ''), o.value === from.value);
        }).join(''));
        paint(mine(f, 'Who'), Array.prototype.map.call(who ? who.options : [], function (o) {
            return chip('who', o.value, o.textContent, o.value === who.value);
        }).join(''));

        var grid = field(f, 'ReceiptGrid'), n = grid ? grid.children.length : 0;
        put(f, 'PhotoT', !n ? 'Add a photo' : n === 1 ? '1 photo added' : n + ' photos added');
        put(f, 'PhotoS', n ? 'Tap to add another' : 'Voucher or payslip');
        show(mine(f, 'NoteBox'), !!f.noteOpen);
        mine(f, 'Note').setAttribute('aria-expanded', f.noteOpen ? 'true' : 'false');

        put(f, 'SlipLead', s.lead); put(f, 'SlipName', s.name); put(f, 'SlipAmt', s.amount);
        put(f, 'SlipHow', s.how); put(f, 'SlipDate', s.date); put(f, 'SlipCount', s.count);
        paint(mine(f, 'SlipLines'), s.lines.map(function (l) {
            return '<div class="apx-line"><span><b>' + esc(l.title) + '</b>' + (l.sub ? '<small>' + esc(l.sub) + '</small>' : '') + '</span>' +
                (l.amount ? '<b class="apx-num">' + esc(l.amount) + '</b>' : '') + '</div>';
        }).join(''));
        put(f, 'ReadyT', s.title);
        paint(mine(f, 'Checks'), s.checks.map(function (c) {
            return '<li' + (c.done ? ' class="is-done"' : '') + '>' + esc(c.label) + '</li>';
        }).join(''));

        // What is missing, said under its own question once Save was pressed.
        each(form.querySelectorAll('[data-err]'), function (p) {
            var bad = f.tried && s.checks.some(function (c) { return !c.done && c.key === p.getAttribute('data-err'); });
            show(p, bad);
        });
        f.todo = s.todo;
    }

    function of(modalId) { return FORMS.filter(function (f) { return f.modal === modalId; })[0]; }
    function fresh(f) {
        clearTimeout(f.resetting);
        f.others = false; f.regular = null; f.hadPicks = false; f.tried = false; f.autoRole = null;
        f.name = val(f, 'WorkerName');
        f.savedDate = val(f, 'Date');
        f.dayOther = false;
        f.noteOpen = !!val(f, 'Notes').trim();
        draw(f);
    }
    // Pay on a worker's row in Project Control: said just before the form opens.
    // who = { name, jobs: [the row's contract ids] }, or null for a plain Add Payment.
    function startWith(who) {
        var f = of('addPayrollModal');
        if (f && f.wired) f.who = who || null;
    }
    function fillFor(f, who) {
        field(f, 'WorkerName').value = who.name;
        nameChanged(f);   // brings their work with it
        if (who.jobs.length === 1) pickJob(f, who.jobs[0]);
        draw(f);
    }
    // Closed, saved or not: the next entry opens empty (owner, 24 Dec 2026). A name, amount or
    // GCash left from a cancelled payment was meant for someone else.
    function closed(modalId) {
        var f = of(modalId);
        if (!f || f.mode !== 'add') return;
        f.who = null;
        $(f.form).reset();
    }
    // A pop-up was just filled in for a new entry, or for the row being edited.
    function opened(modalId) {
        var f = of(modalId);
        if (!f || !f.wired) return;
        var total = field(f, 'Total');
        if (num(total.value) > 0) window.fmtBudgetInput(total);   // Edit opens with the bare number
        // A past year (js/year-view.js): a new payment starts at its 31 December.
        if (f.mode === 'add' && window.YearView && window.YearView.isPast() && !val(f, 'Date')) field(f, 'Date').value = window.YearView.defaultDay('');
        fresh(f);
        if (f.who) fillFor(f, f.who);
        each($(f.modal).querySelectorAll('.apx-form, .apx-side-scroll, form'), function (el) { el.scrollTop = 0; });
    }
    // The save asks this first. false = something is missing, and it now says what, where.
    function ready(modalId) {
        var f = of(modalId);
        if (!f || !f.wired) return true;
        f.tried = true;
        draw(f);
        if (!f.todo) return true;
        var first = Array.prototype.filter.call($(f.form).querySelectorAll('[data-err]'), function (p) { return p.style.display !== 'none'; })[0];
        if (first) {
            var q = first.closest('.apx-sub, .apx-q-box') || first;
            q.scrollIntoView({ block: 'center' });
            var box = q.querySelector('input.apx-in, .apx-money input');
            if (box) box.focus({ preventScroll: true });
        }
        return false;
    }

    function clicked(f, b) {
        var act = b.getAttribute('data-act'), id = b.getAttribute('data-id'), el;
        if (b.hasAttribute('data-method')) { el = field(f, 'Method'); el.value = b.getAttribute('data-method'); fire(el, 'change'); }
        else if (b.hasAttribute('data-day')) pickDay(f, b.getAttribute('data-day'));
        else if (act === 'name') { el = field(f, 'WorkerName'); el.value = id; fire(el, 'input'); }
        else if (act === 'job') pickJob(f, id);
        else if (act === 'regular') pickRegular(f, f.st.regularOn);
        else if (act === 'others') f.others = !f.others;
        else if (act === 'from') pickFrom(f, id);
        else if (act === 'who') { el = field(f, 'PaidPerson'); el.value = id; fire(el, 'change'); }
        else if (act === 'photo') $(f.photo).click();
        else if (act === 'note') { f.noteOpen = !f.noteOpen; draw(f); if (f.noteOpen) field(f, 'Notes').focus(); }
        draw(f);
    }

    function wire(f) {
        var form = $(f.form);
        if (!form || f.wired) return;
        f.wired = true;
        // ready() says what is missing in words, so the browser's own bubble (which a hidden
        // `required` select cannot show) is turned off. Without this script it still guards the form.
        form.noValidate = true;
        f.nameQ = mine(f, 'NameQ').textContent;
        form.addEventListener('click', function (e) {
            var b = e.target.closest('button');
            if (b && b.type !== 'submit') clicked(f, b);
        });
        form.addEventListener('input', function (e) {
            if (e.target.id === f.p + 'WorkerName') nameChanged(f);
            draw(f);
        });
        form.addEventListener('change', function (e) {
            if (e.target.id === f.day && !f.many) setDay(f, e.target.value);
            if (e.target.id === f.day) f.dayOther = true;
            draw(f);
        });
        form.addEventListener('reset', function () { clearTimeout(f.resetting); f.resetting = setTimeout(function () { fresh(f); }, 0); });
        new MutationObserver(function () { draw(f); }).observe(field(f, 'ReceiptGrid'), { childList: true });
        fresh(f);
    }
    function init() { FORMS.forEach(wire); }

    UI.refresh = function () { FORMS.forEach(draw); };
    UI.opened = opened;
    UI.ready = ready;
    UI.startWith = startWith;
    UI.closed = closed;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
