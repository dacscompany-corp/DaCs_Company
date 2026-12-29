// ════════════════════════════════════════════════════════════════════
// NEW / EDIT LABOR CONTRACT — plain questions on the left, the live agreement on the right.
// Spec: docs/superpowers/specs/2026-12-26-labor-contract-form-redesign-design.md
//
// A new look ON TOP of the old fields, like js/add-payroll-ui.js, for three pop-ups. The ids of
// each start with its own prefix, and every old one stays what its own save reads:
//   lc    #laborContractModal, Project Control (also Out Source, by lcCategory):
//         handleSaveLaborContract (js/expenses-module.js), LinkedLabor.formOpened (js/linked-labor.js)
//   pmLc  #pmLaborContractModal, Project Management: pmLcSave (js/pm-admin.js)
//   pmOc  #pmOutsourceContractModal, Project Management's Out Source: pmOcSave (js/pm-admin.js)
// This file only:
//   • draws the names to tap, the words that change, the agreement and the checklist from the fields;
//   • fills in "Their work" for a known name (a new Project Control contract only);
//   • says what is missing (ready), which the save asks first.
// It never saves and reads no table. It never picks a WorkMate account: the main owner does (0113).
// ════════════════════════════════════════════════════════════════════
(function () {
    'use strict';

    // ── The pure half (tests/labor-contract-ui.test.js runs it without a page) ──
    var AE = window.AddExpenseUI, AP = window.AddPayrollUI;   // one peso format, one way to match names
    var SMALL = { single: 'Total agreed price', lumpsum: 'One price for all the jobs', daily: 'No total price' };

    // Who has worked on this project, last paid first: workers for a labor contract, companies
    // for Out Source. A payment belongs to the kind of the contract it paid.
    function known(payroll, contracts, category) {
        var os = category === 'outsource', vendorJob = {};
        (contracts || []).forEach(function (c) { if (c.category === 'outsource') vendorJob[c.id] = true; });
        return AP.people(
            (payroll || []).filter(function (p) { return !!vendorJob[p.contractId] === os; }),
            (contracts || []).filter(function (c) { return (c.category === 'outsource') === os; }));
    }

    // The same for Project Management, where a payment is a line of a daily bill and names its
    // worker only by the contract it paid.
    function knownFromBills(bills, contracts) {
        var who = {}, paid = [];
        (contracts || []).forEach(function (c) { who[c.id] = c.workerName; });
        (bills || []).forEach(function (b) {
            (Array.isArray(b.entries) ? b.entries : []).forEach(function (e) {
                if (e && who[e.contractId]) paid.push({ workerName: who[e.contractId], paymentDate: b.weekEndingDate });
            });
        });
        return AP.people(paid, contracts);
    }

    // The names to tap under the name box.
    function names(list, typed) {
        var t = AP.key(typed);
        var of = function (a, n) { return a.slice(0, n).map(function (p) { return p.name; }); };
        if (!t) return { label: list.length ? 'Worked with you before:' : '', names: of(list, 4) };
        if (list.some(function (p) { return p.key === t; })) return { label: '', names: [] };
        var hits = list.filter(function (p) { return p.key.indexOf(t) >= 0; });
        return { label: hits.length ? 'Is it' : '', names: of(hits, 6) };
    }

    // The words that change with the kind of agreement.
    function words(s) {
        var many = s.shape === 'lumpsum';
        return {
            job: many ? 'Short name for this contract' : 'What is the job?',
            // Edit saves a blank name as a blank, so the job names are not promised there.
            hint: !many ? '' : s.mode === 'edit' ? 'Optional.' : 'Optional. Blank uses the job names.',
            example: many ? 'e.g. General works' : s.category === 'outsource' ? 'e.g. Windows supply & install' : 'e.g. Tiling, kitchen and bathroom',
            price: many ? 'What is the one total price for all the jobs?' : 'What is the total agreed price?',
            priceHint: many ? 'Do not split it per job. Every payment counts down from this one total.'
                : 'Every payment for this job counts down from this price.',
        };
    }

    // Everything the right side says. s = the form as it stands:
    // mode, category, shape, name, job, works[], amount, signed, jobWasBlank (Edit), and
    // trade (null), payType ('') and account (null) where the form does not ask for it.
    function agreement(s) {
        var os = s.category === 'outsource', many = s.shape === 'lumpsum', day = s.shape === 'daily';
        var name = String(s.name || '').trim(), job = String(s.job || '').trim(), trade = String(s.trade || '').trim();
        // An old contract saved without a job name may stay that way: adding one to a signed
        // or paid contract is a change of terms, which would then need a reason.
        var jobOk = many ? s.works.length > 0 : !!job || (s.mode === 'edit' && s.jobWasBlank);
        var checks = [
            { key: 'name', label: os ? 'Company or crew name' : 'Worker’s name', done: !!name },
            { key: 'job', label: many ? 'At least one job' : 'The job', done: jobOk },
            { key: 'amount', label: day ? 'Paid per day, no total needed' : 'Total price', done: day || s.amount > 0 },
        ];
        var todo = checks.filter(function (c) { return !c.done; }).length;
        var rows = os ? [['Kind', 'Out Source']] : [];
        if (s.trade !== null) rows.push(['Their work', trade || 'Not typed yet']);
        if (s.payType) rows.push([os ? 'Hired as' : 'Worker type', s.payType === 'inhouse' ? 'In-house' : 'Pakyaw']);
        if (s.account !== null) rows.push(['WorkMate app', s.account ? 'Linked' : 'Not linked']);
        return {
            name: name || checks[0].label,
            named: !!name,
            big: day ? 'Paid per day' : AE.peso(s.amount),
            bigOn: checks[2].done,
            small: SMALL[s.shape],
            jobsHead: many ? 'Jobs' : 'Job',
            jobs: many ? (s.works.length ? s.works : ['No jobs typed yet']) : [job || 'No job typed yet'],
            rows: rows,
            who: os ? 'Company or crew' : 'Worker',
            sign: s.signed ? 'Signed copy added' : 'No signed copy yet',
            checks: checks,
            todo: todo,
            title: todo ? todo + ' more to fill in' : 'Ready to save',
        };
    }

    // What the saves call. Without a page (or before it is read) nothing is drawn or stopped.
    function idle() {
        return { refresh: function () {}, opened: function () {}, askReason: function () {}, ready: function () { return true; } };
    }
    var UI = Object.assign(idle(), {   // Project Control's own; the other two are inside it
        known: known, knownFromBills: knownFromBills, names: names, words: words, agreement: agreement,
        pmLc: idle(), pmOc: idle(),
    });
    window.LaborContractUI = UI;
    if (typeof document === 'undefined') return;

    // ── The page half ───────────────────────────────────────────────────
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function show(el, on) { el.style.display = on ? '' : 'none'; }
    function bad(el, on) { el.classList.toggle('is-bad', !!on); }

    // One pop-up. cfg: id (the prefix), form (the form's id), vendor() and people(vendor).
    function makeForm(cfg) {
        var form = null, contract = null;      // contract: the one being edited, null for a new one
        var tried = false, reasonAsked = false, noteOpen = false;
        var filledWork = '';                   // the work this file filled in, so another name may replace it
        var now = null;                        // the last agreement drawn

        function $(name) { return document.getElementById(cfg.id + name); }
        var opt = $;                           // a field only some of the pop-ups have: it may be missing
        function put(name, t) { var el = $(name); if (el.textContent !== t) el.textContent = t; }
        function paint(name, html) { var el = $(name); if (el._drawn !== html) { el._drawn = html; el.innerHTML = html; } }
        function shown(name) { return $(name).style.display !== 'none'; }
        function asked(row) { var el = opt(row); return !!el && el.style.display !== 'none'; }
        function each(sel, fn) { Array.prototype.forEach.call(form.querySelectorAll(sel), fn); }
        function picked(what) { var el = form.querySelector('input[name="' + cfg.id + what + '"]:checked'); return el ? el.value : ''; }

        function account(vendor) {
            if (vendor || !opt('AccountGroup')) return null;
            if (contract) return !!contract.workerId;
            return asked('AccountGroup') ? !!opt('Account').value : null;
        }
        function stateNow() {
            var works = [], vendor = cfg.vendor();
            each('.lc-work-input', function (i) { if (i.value.trim()) works.push(i.value.trim()); });
            return {
                mode: contract ? 'edit' : 'new',
                category: vendor ? 'outsource' : 'labor',
                shape: { lumpsum: 'lumpsum', daily: 'daily' }[picked('Shape')] || 'single',
                name: $('Worker').value,
                trade: asked('TradeRow') ? opt('Trade').value : null,
                payType: asked('PayTypeRow') ? picked('PayType') : '',
                job: $('Scope').value, works: works,
                amount: AE.num($('Amount').value),
                signed: shown('AgrPdfRemoveBtn'),
                account: account(vendor),
                jobWasBlank: !!contract && !String(contract.scope || '').trim(),
            };
        }

        function draw() {
            if (!form) return;
            var s = stateNow(), a = now = agreement(s), w = words(s), reason = opt('Reason');

            var tap = names(cfg.people(s.category === 'outsource'), s.name);
            show($('xPeople'), !!tap.label);
            paint('xPeople', '<span class="apx-lead">' + esc(tap.label) + '</span>' + tap.names.map(function (n) {
                return '<button type="button" class="apx-chip" data-name="' + esc(n) + '">' + esc(n) + '</button>';
            }).join(''));

            put('ScopeLabel', w.job);
            put('ScopeHint', w.hint);
            $('Scope').placeholder = w.example;
            put('AmountLabel', w.price);
            put('AmountHint', w.priceHint);

            var many = s.shape === 'lumpsum', missing = {};
            if (tried) a.checks.forEach(function (c) { if (!c.done) missing[c.key === 'job' && many ? 'works' : c.key] = true; });
            missing.reason = reasonAsked && !!reason && !reason.value.trim();
            each('[data-err]', function (p) { show(p, !!missing[p.getAttribute('data-err')]); });
            form.querySelector('[data-err="name"]').textContent = s.category === 'outsource' ? 'Type the company or crew name.' : 'Type the worker’s name.';
            bad($('Worker'), missing.name);
            bad($('Scope'), missing.job);
            if (reason) bad(reason, missing.reason);
            bad($('Amount').parentNode, missing.amount);
            each('.lc-work-input', function (i) { bad(i, missing.works); });

            $('xFile').classList.toggle('is-on', s.signed);
            show($('Notes'), noteOpen || !!$('Notes').value.trim());
            $('xNote').setAttribute('aria-expanded', String(shown('Notes')));

            put('xName', a.name);
            $('xName').classList.toggle('is-empty', !a.named);
            put('xBig', a.big);
            $('xBig').classList.toggle('is-empty', !a.bigOn);
            put('xSmall', a.small);
            paint('xJobs', '<small>' + esc(a.jobsHead) + '</small>' + a.jobs.map(function (j) { return '<b>' + esc(j) + '</b>'; }).join(''));
            paint('xRows', a.rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join(''));
            put('AgrWorkerName', a.name);
            put('xWho', a.who);
            put('xSigned', a.sign);
            put('xReady', a.title);
            paint('xChecks', a.checks.map(function (c) {
                return '<li' + (c.done ? ' class="is-done"' : '') + '>' + esc(c.label) + '<span class="apx-sr">' + (c.done ? ' (done)' : ' (missing)') + '</span></li>';
            }).join(''));
        }

        // A new contract only: on an old one, their work is a term of the contract.
        function nameChanged() {
            var box = opt('Trade'), was = box ? box.value.trim() : '';
            if (!box || contract || (was && was !== filledWork)) return;
            var k = AP.key($('Worker').value);
            var who = cfg.people(cfg.vendor()).filter(function (p) { return p.key === k; })[0];
            box.value = filledWork = who ? who.role : '';
        }

        function focusError() {
            var first = Array.prototype.filter.call(form.querySelectorAll('[data-err]'), function (p) { return p.style.display !== 'none'; })[0];
            if (!first) return;
            var q = first.closest('.apx-q-box'), box = q.querySelector('.apx-in, .apx-money input, .lc-work-input');
            q.scrollIntoView({ block: 'center' });
            if (box) box.focus({ preventScroll: true });
        }

        function init() {
            form = document.getElementById(cfg.form);
            if (!form) return;
            // ready() says what is missing in words, so the browser's own bubble is turned off.
            // Without this script it still guards the form.
            form.noValidate = true;
            form.addEventListener('click', function (e) {
                var b = e.target.closest('button');
                if (!b || b.type === 'submit') return;
                var act = b.getAttribute('data-act');
                if (b.hasAttribute('data-name')) {
                    $('Worker').value = b.getAttribute('data-name');
                    nameChanged();
                    $('Worker').focus();
                } else if (act === 'file') $('AgrPdfInput').click();
                else if (act === 'note') {
                    noteOpen = !shown('Notes');
                    draw();
                    if (noteOpen) $('Notes').focus();
                }
                draw();
            });
            form.addEventListener('input', function (e) {
                if (e.target === $('Worker')) nameChanged();
                draw();
            });
            form.addEventListener('change', draw);
            draw();
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
        else init();

        return {
            refresh: draw,
            // The pop-up was just filled in: for a new contract (null), or for the one being edited.
            opened: function (c) {
                if (!form) return;
                contract = c || null;
                tried = reasonAsked = noteOpen = false;
                filledWork = '';
                put('ModalSub', contract ? 'Change what was agreed.' : 'Write down who will do the job and the price you agreed on.');
                put('SaveBtn', contract ? 'Save changes' : 'Save contract');
                draw();
                each('.apx-form, .apx-side-scroll', function (el) { el.scrollTop = 0; });
                form.scrollTop = 0;
            },
            // The save asks this first. false = something is missing, and it now says what, where.
            ready: function () {
                if (!form) return true;
                tried = true;
                draw();
                if (!now.todo) return true;
                focusError();
                return false;
            },
            // The server refused a change of a signed or paid contract's terms without a reason.
            askReason: function () {
                if (!form) return;
                reasonAsked = true;
                draw();
                focusError();
            },
        };
    }

    // The lists each module has loaded; an empty one if that module is not on the page.
    Object.assign(UI, makeForm({
        id: 'lc', form: 'laborContractForm',
        vendor: function () { return document.getElementById('lcCategory').value === 'outsource'; },
        people: function (vendor) {
            var contracts = window.lcLaborOnly ? window.lcLaborOnly().concat(window.lcOutsourceOnly()) : [];
            return known(typeof expPayroll !== 'undefined' ? expPayroll : [], contracts, vendor ? 'outsource' : 'labor');
        },
    }));
    function pmForm(id, form, vendor, contracts) {
        Object.assign(UI[id], makeForm({
            id: id, form: form,
            vendor: function () { return vendor; },
            people: function () { return knownFromBills(typeof _pmWeekBills !== 'undefined' ? _pmWeekBills : [], contracts()); },
        }));
    }
    pmForm('pmLc', 'pmLaborContractForm', false, function () { return typeof _pmLaborContracts !== 'undefined' ? _pmLaborContracts : []; });
    pmForm('pmOc', 'pmOutsourceContractForm', true, function () { return typeof _pmOutsourceContracts !== 'undefined' ? _pmOutsourceContracts : []; });
})();
