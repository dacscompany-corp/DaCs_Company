// Petty cash Download PDF tests - run with:  node tests/petty-cash-pdf.test.js
// Zero dependencies. Requires js/petty-cash-pdf.js directly (its pure part).
// Spec: docs/superpowers/specs/2026-12-09-petty-cash-pdf-design.md
'use strict';
process.env.TZ = 'America/Los_Angeles';
const fs = require('fs');
const path = require('path');
const PA = require('../js/purchasing-admin-core.js');
const P = require('../js/petty-cash-pdf.js');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

let failed = 0;
const pending = [];
function test(name, fn) {
  pending.push(Promise.resolve().then(fn).then(
    () => console.log('ok   ' + name),
    (e) => { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }));
}
function ok(c, msg) { if (!c) throw new Error(msg || 'not ok'); }
function eq(a, b, msg) { if (a !== b) throw new Error((msg || 'not equal') + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b)); }
const r2 = (n) => Math.round(Number(n) * 100) / 100;

// ── Fixture: 18–21 Nov 2026, one buyer ──────────────────────────────
// 18: +20,000 received; paid 3,300 (pu1) + 110 (pu2, two projects, delivery + discount);
//     labor 1,000 + 500 (one split payroll entry); overhead 120 (Company overhead). Spent 5,030.
// 19: +50 refund; paid 10 (pu3: part payment of 30 over three projects), 200 (pu4, warehouse),
//     250 (pu5, detail missing, purchase voided), 400 (pu6, payment voided on 21 Nov). Spent 860.
// 20: +15,000 received (buyer says not received); 1,000 returned to the owner. Nothing spent.
// 21: correction +400 (pu6's payment voided); overhead 99 at De Leon. Spent 99.
function pay(o) {
  return Object.assign({ method: 'cash', note: null, proof_url: null, docs: {}, purchase_status: 'recorded',
    projects: [], warehouse: false, items: [], voided_on: null }, o);
}
function day(d, o) {
  return Object.assign({ day: d, received: [], refunds_in: [], payments: [], spends: [], returns: [], reversals: [] }, o);
}
const REP = {
  buyer_id: 'b1', name: 'Marc Ibardalosa', from: '2026-11-18', to: '2026-11-21', opening: 500, closing: 28961,
  days: [
    day('2026-11-18', { opening: 500, closing: 15470,
      received: [{ id: 'i1', amount: 20000, method: 'gcash', note: '', disputed: false, voided_on: null }],
      payments: [
        pay({ id: 'x1', amount: 3300, method: 'gcash', purchase_id: 'pu1', supplier: 'Saltlake Hardware',
              projects: ['De Leon Residence'], items: ['CM 4761'], docs: { payment_receipt_url: 'purchases/r.jpg' } }),
        pay({ id: 'x2', amount: 110, purchase_id: 'pu2', supplier: 'Ace', projects: ['De Leon Residence', 'Sulit Residence'],
              items: ['Sack', 'Gloves'], proof_url: 'pettyCash/p.jpg' }),
      ],
      spends: [
        { id: 's1', kind: 'payroll', amount: 1000, label: 'Juan · Mason', place: 'Sulit Residence', split_group: 'g1', voided_on: null },
        { id: 's2', kind: 'payroll', amount: 500, label: 'Juan · Mason', place: 'Sulit Residence', split_group: 'g1', voided_on: null },
        { id: 's3', kind: 'overhead', amount: 120, label: 'Delivery Fee', place: 'Company overhead', split_group: null, voided_on: null },
      ] }),
    day('2026-11-19', { opening: 15470, closing: 14660,
      refunds_in: [{ id: 'r1', amount: 50, purchase_id: 'pu1', supplier: 'Saltlake Hardware', funded_by: 'petty_cash', voided_on: null }],
      payments: [
        pay({ id: 'x3', amount: 10, purchase_id: 'pu3', supplier: 'Ace', projects: ['Alpha', 'Bravo', 'Charlie'], items: ['A1', 'B1', 'C1'] }),
        pay({ id: 'x4', amount: 200, purchase_id: 'pu4', supplier: 'Wilcon', warehouse: true, items: ['Paint'] }),
        pay({ id: 'x5', amount: 250, method: 'gcash', purchase_id: 'pu5', supplier: 'Gone Supply', projects: ['De Leon Residence'],
              items: ['Nails', 'Wire'], purchase_status: 'void' }),
        pay({ id: 'x6', amount: 400, method: 'gcash', purchase_id: 'pu6', supplier: 'Mirror Co', projects: ['Sulit Residence'],
              items: ['Mirror'], voided_on: '2026-11-21' }),
      ] }),
    day('2026-11-20', { opening: 14660, closing: 28660,
      received: [{ id: 'i2', amount: 15000, method: 'gcash', note: '', disputed: true, voided_on: null }],
      returns: [{ id: 'rt1', amount: 1000, handed_on: '2026-11-20', handed_to: 'Owner', confirmed_at: '2026-11-20T03:00:00Z', voided_on: null }] }),
    day('2026-11-21', { opening: 28660, closing: 28961,
      spends: [{ id: 's4', kind: 'overhead', amount: 99, label: 'IT load', place: 'De Leon Residence', split_group: null, voided_on: null }],
      reversals: [{ what: 'Paid to supplier', entry_day: '2026-11-19', amount: 400, effect: 400, reason: 'Wrong supplier' }] }),
  ],
  pending_returns: [{ id: 'rt2', amount: 300, handed_on: '2026-11-21' }],
  counts: [{ counted_on: '2026-11-21', counted: 28900, recorded: 28961, note: '' }],
};
function line(n, folder, item, q, unit, amount) {
  return { line: n, destination: folder ? 'project' : 'warehouse', folder_id: folder ? 'f-' + folder : null,
           folder_name: folder || '', item_name: item, quantity: q, unit: unit, amount: amount };
}
const PURCHASES = {
  pu1: { id: 'pu1', supplier: 'Saltlake Hardware', docs: { payment_receipt_url: 'purchases/r.jpg' }, lines: [line(1, 'De Leon Residence', 'CM 4761', 2, 'pcs', 3300)], charges: [] },
  pu2: { id: 'pu2', supplier: 'Ace', docs: {}, lines: [line(1, 'De Leon Residence', 'Sack', 2, 'pcs', 60), line(2, 'Sulit Residence', 'Gloves', 1, 'pair', 40)],
         charges: [{ kind: 'delivery_fee', amount: 20, shares: [{ line: 1, amount: 12 }, { line: 2, amount: 8 }] },
                   { kind: 'discount', amount: 10, shares: [{ line: 1, amount: 6 }, { line: 2, amount: 4 }] }] },
  pu3: { id: 'pu3', supplier: 'Ace', docs: {}, lines: [line(1, 'Alpha', 'A1', 1, 'pc', 10), line(2, 'Bravo', 'B1', 1, 'pc', 10), line(3, 'Charlie', 'C1', 1, 'pc', 10)], charges: [] },
  pu4: { id: 'pu4', supplier: 'Wilcon', docs: {}, lines: [line(1, null, 'Paint', 1, 'gal', 200)], charges: [] },
  pu5: null,
  pu6: { id: 'pu6', supplier: 'Mirror Co', docs: {}, lines: [line(1, 'Sulit Residence', 'Mirror', 1, 'pc', 400)], charges: [] },
};
const M = () => P.pcpModel(REP, PURCHASES, '2026-11-21');
const section = (m, d) => m.sections.find(s => s.day === d);
const card = (s, name) => s.cards.find(c => c.name === name);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// The same report cut at 20 Nov: pu6's payment (voided 21 Nov) was voided after these days.
const REP_20 = Object.assign({}, REP, { to: '2026-11-20', closing: 28660, days: REP.days.slice(0, 3) });
// The owner's 17 Dec 2026 Daily report (staff): opening 965; 2 × 4,000 received (one voided);
// 4 × 249 overhead "Dacs Delivery" at De Leon (3 voided); 716 + 249 returned; closing 3,751.
const sp17 = (id, voided) => ({ id, kind: 'overhead', amount: 249, label: 'Dacs Delivery', place: 'De Leon Residence', split_group: null,
                                voided_on: voided ? '2026-12-17' : null });
const rv17 = (effect, what) => ({ what, entry_day: '2026-12-17', effect, amount: Math.abs(effect), reason: '' });
const REP17 = { buyer_id: 'b2', name: 'staff', from: '2026-12-17', to: '2026-12-17', opening: 965, closing: 3751,
  days: [day('2026-12-17', { opening: 965, closing: 3751,
    received: [{ id: 'i1', amount: 4000, method: 'cash', voided_on: '2026-12-17' }, { id: 'i2', amount: 4000, method: 'cash', voided_on: null }],
    spends: [sp17('s1', true), sp17('s2', true), sp17('s3', true), sp17('s4', false)],
    returns: [{ id: 'r1', amount: 716, handed_on: '2026-12-17', voided_on: null }, { id: 'r2', amount: 249, handed_on: '2026-12-17', voided_on: null }],
    reversals: [rv17(249, 'Paid overhead'), rv17(249, 'Paid overhead'), rv17(249, 'Paid overhead'), rv17(-4000, 'Petty cash given')] })] };
// Three days ending short, an earlier short day, every kind of money out.
const SHORT = { name: 'Short Test', from: '2026-12-15', to: '2026-12-17', opening: 200, closing: -340,
  days: [
    day('2026-12-15', { opening: 200, closing: -100, payments: [pay({ id: 'p1', amount: 300, items: ['Cement'], supplier: 'Holcim', projects: ['X'] })] }),
    day('2026-12-16', { opening: -100, closing: 400, received: [{ id: 'i1', amount: 2000, method: 'gcash' }],
      spends: [{ id: 's1', kind: 'payroll', amount: 1500, label: 'Juan', place: 'Y', split_group: null }] }),
    day('2026-12-17', { opening: 400, closing: -340,
      spends: [{ id: 's2', kind: 'overhead', amount: 240, label: 'Delivery', place: 'Company overhead', split_group: null }],
      returns: [{ id: 'r1', amount: 500, handed_on: '2026-12-17' }] })] };
// A void of an entry from before these days; ₱300 received and voided within them.
const OLDVOID = { name: 'Old void', from: '2026-12-17', to: '2026-12-17', opening: 5000, closing: 1000,
  days: [day('2026-12-17', { opening: 5000, closing: 1000,
    received: [{ id: 'i', amount: 300, method: 'cash', voided_on: '2026-12-17' }],
    reversals: [rv17(-300, 'Petty cash given'), { what: 'Petty cash given', entry_day: '2026-12-10', amount: 4000, effect: -4000, reason: '' }] })] };

// The screen's summary card (purchasing-admin-cash.js reportRail), lifted from the live file.
const screen = (() => {
  const cash = read('js/purchasing-admin-cash.js');
  const a = cash.indexOf('    function reportRail(');
  const rail = cash.slice(a, cash.indexOf('\n    }\n', a) + 6);
  const tables = cash.slice(cash.indexOf('    const DR_COLOR'), cash.indexOf('    function reportGrouped('));
  const esc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return new Function('PA', 'esc', tables + rail + '\nreturn { reportRail, DR_COLOR, DR_SHORT };')(PA, esc);
})();

// ── Task 1: range ───────────────────────────────────────────────────
test('pcpRange: 7 days is ok, 8 is too long, backwards is bad', () => {
  const a = P.pcpRange('2026-11-18', '2026-11-24');
  ok(a.ok, 'ok'); eq(a.days.length, 7, 'days'); eq(a.days[0], '2026-11-18'); eq(a.days[6], '2026-11-24'); eq(a.reason, '');
  const b = P.pcpRange('2026-11-18', '2026-11-25');
  ok(!b.ok, 'too long'); eq(b.reason, 'TOO_LONG');
  const c = P.pcpRange('2026-11-21', '2026-11-18');
  ok(!c.ok, 'backwards'); eq(c.reason, 'BAD_RANGE');
  eq(P.pcpRange('nope', '2026-11-18').reason, 'BAD_RANGE', 'bad text');
  eq(P.pcpRange('2026-11-30', '2026-12-02').days.join(','), '2026-11-30,2026-12-01,2026-12-02', 'across months');
});

test('pcpPurchaseIds lists each petty cash purchase still counted, once (pu6\'s payment was voided within the days)', () => {
  eq(P.pcpPurchaseIds(REP).slice().sort().join(','), 'pu1,pu2,pu3,pu4,pu5');
});

// ── Task 1: the money agrees with the Daily report ──────────────────
// Owner, 17 Dec 2026: an entry voided within these days is left out, with its
// void — pu6's ₱400 payment (19 Nov, voided 21 Nov) and its +₱400 correction.
test('opening + received + refunds - paid out - returns = closing, voided entries left out', () => {
  const m = M();
  eq(m.opening, 500); eq(m.received, 35000); eq(m.refunds, 50); eq(m.paidOut, 5589); eq(m.returns, 1000);
  eq(r2(m.opening + m.received + m.refunds - m.paidOut - m.returns), REP.closing, 'identity');
  eq(m.left, 28961); eq(m.shortfall, 0);
  eq(m.whole, 35550, 'left + money out'); eq(m.pctLeft, 81, '28,961 of 35,550');
});

test('How much petty cash is left: the summary card\'s lines, Opening to Petty cash left', () => {
  const m = M();
  eq(JSON.stringify(m.walk.map(w => [w.sign, w.label, w.amount])), JSON.stringify([
    ['+', 'Money in', 35050], ['−', 'Paid to suppliers', 3870], ['−', 'Paid labor', 1500],
    ['−', 'Paid overhead', 219], ['−', 'Returned to the owner', 1000]]));
  eq(m.walk.reduce((s, w) => r2(s + (w.sign === '+' ? w.amount : -w.amount)), m.opening), REP.closing, 'walk end');
  eq(m.outs.map(o => o.label + ' ' + o.amount).join(', '), 'Suppliers 3870, Labor 1500, Overhead 219, Returned 1000');
});

test('the balance section shows the same lines as the screen\'s card, for every report', () => {
  for (const rep of [REP, REP17, SHORT, OLDVOID]) {
    const g = PA.reportGroups(rep);
    const card = text(screen.reportRail(g));
    const m = P.pcpModel(rep, PURCHASES, '2026-12-17');
    const sec = text(P.pcpUnits(m).find(u => u.html.includes('How much petty cash is left')).html);
    m.walk.forEach(w => {
      ok(card.includes(w.sign + ' ' + w.label + ' ' + PA.peso(w.amount)), rep.name + ': card lacks ' + w.label);
      ok(sec.includes(w.sign + ' ' + w.label + ' ' + (w.sign === '−' ? '−' : '') + PA.peso(w.amount)), rep.name + ': PDF lacks ' + w.label + ' in ' + sec);
    });
    eq(m.walk.length, g.groups.filter(x => x.live > 0).length, rep.name + ': one line per kind on the card');
    ok(sec.includes('Petty cash left ' + PA.peso(m.left)) && card.includes('Closing ' + PA.peso(g.held)) && m.left === g.held, rep.name + ': the end');
    ['Petty cash received ·', 'Correction:', 'Spent on ', 'Refund from'].forEach(s => ok(!sec.includes(s), rep.name + ': still lists "' + s + '"'));
  }
});

test('each day spent equals the Daily report card\'s counted rows for that day', () => {
  const m = M();
  const g = PA.reportGroups(REP);
  const rows = g.groups.filter(x => ['supplier', 'labor', 'overhead'].includes(x.key)).flatMap(x => x.rows).filter(r => r.counted);
  m.spentDays.forEach(d => {
    const want = r2(rows.filter(r => r.day === d.day).reduce((s, r) => s - r.amount, 0));
    eq(d.spent, want, 'spent ' + d.day);
    eq(section(m, d.day).spent, want, 'section ' + d.day);
    eq(r2(section(m, d.day).cards.reduce((s, c) => s + c.total, 0)), want, 'cards ' + d.day);
  });
  eq(m.spentDays.map(d => d.day).join(','), '2026-11-18,2026-11-19,2026-11-21', 'days with spending');
});

test('a day with only money in has no section, but its money is in the summary', () => {
  const m = M();
  ok(!section(m, '2026-11-20'), 'no 20 Nov section');
  eq(m.receivedOn.join(','), '2026-11-18,2026-11-20', 'both receipts counted');
  ok(U()[0].html.includes('2 times · 18 Nov &amp; 20 Nov'), 'received box');
});

// ── Task 1: purchases on cards ──────────────────────────────────────
test('a purchase for two projects is split by each project share, charges included', () => {
  const s = section(M(), '2026-11-18');
  const deLeon = card(s, 'De Leon Residence'), sulit = card(s, 'Sulit Residence');
  eq(deLeon.total, 3366, 'De Leon = 3,300 + 66'); eq(sulit.total, 1544, 'Sulit = 44 + labor 1,500');
  const names = deLeon.items.map(i => i.name);
  ok(names.includes('Sack') && names.includes('Delivery fee') && names.includes('Discount'), 'De Leon items ' + names);
  eq(deLeon.items.find(i => i.name === 'Discount').amount, -6, 'discount share negative');
  eq(deLeon.items.find(i => i.name === 'Delivery fee').amount, 12, 'delivery share');
  eq(deLeon.items.find(i => i.name === 'Sack').qty, '2 pcs', 'qty with unit');
  ok(/Materials · Saltlake Hardware · receipt attached/.test(deLeon.items.find(i => i.name === 'CM 4761').sub), 'receipt sub');
  ok(/payment proof attached/.test(deLeon.items.find(i => i.name === 'Sack').sub), 'proof sub');
  eq(deLeon.tag, 'Project Control');
  ok(/Paid by GCash/.test(deLeon.sub) && /Paid by Cash/.test(deLeon.sub), 'methods in sub: ' + deLeon.sub);
});

test('an uneven split: the last project takes the remainder, part payment noted', () => {
  const s = section(M(), '2026-11-19');
  const a = card(s, 'Alpha'), b = card(s, 'Bravo'), c = card(s, 'Charlie');
  eq(a.total, 3.33); eq(b.total, 3.33); eq(c.total, 3.34);
  ok(/^Part payment ₱3\.33 of ₱30\.00 · Ace$/.test(a.note), 'note: ' + a.note);
  ok(/^Part payment ₱3\.34 of ₱30\.00 · Ace$/.test(c.note), 'note: ' + c.note);
  eq(a.items[0].amount, 10, 'item keeps its full amount');
});

test('warehouse lines go on a Company stock card, no-project overhead on Company overhead', () => {
  const m = M();
  const stock = card(section(m, '2026-11-19'), 'Company stock');
  ok(stock, 'stock card'); eq(stock.tag, 'Company stock'); eq(stock.total, 200);
  const co = card(section(m, '2026-11-18'), 'Company overhead');
  ok(co, 'company card'); eq(co.tag, 'Company overhead'); eq(co.items[0].sub, 'Overhead'); eq(co.total, 120);
});

test('a purchase whose detail failed shows as one line with a note', () => {
  const m = M();
  const dl = card(section(m, '2026-11-19'), 'De Leon Residence');
  const it = dl.items.find(i => i.name === 'Nails, Wire');
  ok(it, 'one line'); eq(it.amount, 250); eq(it.qty, '—');
  ok(/purchase voided/.test(it.sub), 'void word: ' + it.sub);
  ok(m.notes.some(n => n === 'Item detail could not be loaded for Gone Supply on 19 Nov; shown as one line.'), 'note');
});

test('a split payroll entry is one item; a payment voided within the days is left out', () => {
  const m = M();
  const sulit18 = card(section(m, '2026-11-18'), 'Sulit Residence');
  const labor = sulit18.items.filter(i => i.sub === 'Labor payroll');
  eq(labor.length, 1, 'one labor row'); eq(labor[0].amount, 1500); eq(labor[0].name, 'Juan · Mason');
  ok(!card(section(m, '2026-11-19'), 'Sulit Residence'), 'the Mirror (voided 21 Nov) is not on 19 Nov');
  eq(section(m, '2026-11-19').spent, 460, '860 − 400');
  ok(m.notes.includes('Entries voided within these days are left out, and so are their voids.'), 'note: ' + m.notes);
});

test('an entry voided after the days still counts, marked Voided; its day is unchanged', () => {
  const m = P.pcpModel(REP_20, PURCHASES, '2026-11-20');
  const mirror = card(section(m, '2026-11-19'), 'Sulit Residence').items.find(i => i.name === 'Mirror');
  eq(mirror.voided, '2026-11-21', 'voided day'); eq(mirror.amount, 400);
  eq(section(m, '2026-11-19').spent, 860, 'counted on its day');
  ok(m.notes.includes('An entry voided after these days still counts here, marked Voided.'), 'note: ' + m.notes);
  ok(!m.notes.some(n => /left out/.test(n)), 'nothing left out');
  ok(P.pcpUnits(m).some(u => u.html.includes('VOIDED 21 NOV')), 'marked on the card');
});

// ── Task 1: summary parts ───────────────────────────────────────────
test('by project: largest first, totals by day add up', () => {
  const m = M();
  eq(m.projects[0].name, 'De Leon Residence'); eq(m.projects[0].total, 3715);
  eq(m.projects[0].byDay['2026-11-18'], 3366); eq(m.projects[0].byDay['2026-11-21'], 99);
  eq(m.totals.total, 5589);
  eq(m.totals.byDay['2026-11-19'], 460);
  eq(r2(m.projects.reduce((s, p) => s + p.total, 0)), 5589, 'rows add up');
  eq(m.projects.find(p => p.name === 'Sulit Residence').total, 1544, 'Sulit without the voided Mirror');
});

test('the last day: Spent today or Spent on, newest section first with its breakdown', () => {
  const m = M();
  eq(m.last.label, 'Spent today'); eq(m.last.spent, 99); eq(m.last.places, 1);
  eq(m.sections[0].day, '2026-11-21'); eq(m.sections[0].heading, 'Today · Saturday 21 Nov');
  eq(m.sections[1].heading, 'Thursday 19 Nov');
  eq(JSON.stringify(m.sections[0].breakdown), JSON.stringify({ materials: 0, overhead: 99, labor: 0 }));
  eq(m.sections[1].breakdown, null);
  const later = P.pcpModel(REP, PURCHASES, '2026-11-25');
  eq(later.last.label, 'Spent on 21 Nov'); eq(later.sections[0].heading, 'Saturday 21 Nov');
});

test('notes: returns waiting and cash counts', () => {
  const m = M();
  ok(m.notes.some(n => /Returns waiting for your confirmation/.test(n) && /₱300\.00/.test(n)), 'pending return');
  ok(m.notes.some(n => n === 'Cash count 21 Nov: counted ₱28,900.00, app ₱28,961.00'), 'count');
});

test('below zero: left is 0 and the shortfall is shown', () => {
  const rep = Object.assign({}, REP, { closing: -50 });
  const m = P.pcpModel(rep, PURCHASES, '2026-11-21');
  eq(m.left, 0); eq(m.shortfall, 50); eq(m.pctLeft, 0);
});

test('range text: one month, across months, across years, one day', () => {
  eq(M().rangeText, 'Wednesday 18 – Saturday 21 November 2026');
  const t = (f, to) => P.pcpModel(Object.assign({}, REP, { from: f, to: to }), PURCHASES, '2026-11-21').rangeText;
  eq(t('2026-11-30', '2026-12-02'), 'Monday 30 November – Wednesday 2 December 2026');
  eq(t('2026-12-30', '2027-01-02'), 'Wednesday 30 December 2026 – Saturday 2 January 2027');
  eq(t('2026-11-21', '2026-11-21'), 'Saturday 21 November 2026');
});

// ── Task 2: HTML pieces ─────────────────────────────────────────────
const U = () => P.pcpUnits(M());

test('units: the summary starts with the hero, each day with its band, newest day first', () => {
  const us = U(), m = M();
  eq(us[0].kind, 'hero'); eq(us[0].section, 0);
  m.sections.forEach((s, k) => {
    const first = us.find(u => u.section === k + 1);
    ok(first && first.kind === 'band', 'section ' + (k + 1) + ' starts with a band');
    ok(first.html.includes(s.heading), 'band heading ' + s.heading);
  });
  ok(us[us.findIndex(u => u.section === 1)].html.includes('Today · Saturday 21 Nov'), 'newest first');
  ok(us.every(u => typeof u.html === 'string' && u.html.length), 'every unit has html');
});

test('units: band and card heads carry a continued twin', () => {
  U().filter(u => u.kind === 'band' || u.kind === 'cardHead').forEach(u => ok(/continued/.test(u.contHtml || ''), u.kind + ' cont'));
});

test('units: names are escaped everywhere', () => {
  const rep = JSON.parse(JSON.stringify(REP));
  rep.name = 'Marc <b>';
  rep.days[0].payments[0].supplier = 'A<b>&"C"';
  const pur = Object.assign({}, PURCHASES, { pu1: Object.assign({}, PURCHASES.pu1, { supplier: 'A<b>&"C"',
    lines: [line(1, 'De <i>Leon', 'CM <4761>', 2, 'pcs', 3300)] }) });
  const html = P.pcpUnits(P.pcpModel(rep, pur, '2026-11-21')).map(u => u.html + (u.contHtml || '')).join('');
  ok(html.includes('A&lt;b&gt;&amp;&quot;C&quot;'), 'supplier escaped');
  ok(html.includes('De &lt;i&gt;Leon') && html.includes('CM &lt;4761&gt;') && html.includes('Marc &lt;b&gt;'), 'names escaped');
  ok(!html.includes('A<b>') && !html.includes('<i>Leon') && !html.includes('Marc <b>'), 'nothing raw');
});

test('units: shortfall shows only below zero', () => {
  const html = (closing) => P.pcpUnits(P.pcpModel(Object.assign({}, REP, { closing: closing }), PURCHASES, '2026-11-21')).map(u => u.html).join('');
  ok(!html(28961).includes('Unreconciled shortfall'), 'none at 28,961');
  ok(html(-50).includes('Unreconciled shortfall ₱50.00'), 'shown at -50');
});

test('units: project cards carry PROJECT CONTROL and PETTY CASH; Company stock only PETTY CASH', () => {
  const heads = U().filter(u => u.kind === 'cardHead');
  const dl = heads.find(u => u.html.includes('De Leon Residence'));
  ok(dl.html.includes('PROJECT CONTROL') && dl.html.includes('PETTY CASH'), 'De Leon tags');
  const st = heads.find(u => u.html.includes('Company stock'));
  ok(st.html.includes('PETTY CASH') && !st.html.includes('PROJECT CONTROL'), 'stock tags');
  ok(U().some(u => u.html.includes('Part payment ₱3.33 of ₱30.00')), 'part payment shown');
  ok(!U().some(u => u.html.includes('VOIDED') || u.html.includes('Mirror')), 'the voided Mirror is not shown');
  ok(U().some(u => u.html.includes('−₱6.00')), 'discount shown with a minus');
});

test('units: summary has ledger, spent per day, by project and the newest breakdown', () => {
  const html = U().filter(u => u.section === 0).map(u => u.html).join('');
  ['How much petty cash is left', 'Spent per day', 'By project', 'Petty Cash &amp; Expenses', 'Petty cash holder: Marc Ibardalosa',
   '₱35,000.00', '₱5,589.00', '₱28,961.00', 'Spent today', '+ Money in', '− Paid to suppliers', 'Petty cash left',
   'Left ₱28,961.00', 'Suppliers ₱3,870.00', 'Returned ₱1,000.00', '81%'].forEach(t => ok(html.includes(t), 'summary has ' + t));
  ok(!html.includes('₱5,989.00'), 'the voided ₱400 is not in Paid out');
  const day = U().filter(u => u.section === 1).map(u => u.html).join('');
  ok(/MATERIALS/.test(day) && /OVERHEAD/.test(day) && /LABOR PAYROLL/.test(day), 'breakdown on the newest day');
  ok(!U().filter(u => u.section === 2).map(u => u.html).join('').includes('LABOR PAYROLL'), 'not on older days');
});

// ── Task 2: sheets ──────────────────────────────────────────────────
const u = (kind, section, card) => ({ kind: kind, section: section, card: card || null, html: kind, contHtml: kind + ' continued' });

test('paginate: a long card continues under a repeated band and card head', () => {
  const us = [u('hero', 0), u('block', 0), u('band', 1), u('cardHead', 1, 'c1')];
  for (let i = 0; i < 30; i++) us.push(u('row', 1, 'c1'));
  us.push(u('cardFoot', 1, 'c1'), u('band', 2), u('cardHead', 2, 'c2'), u('row', 2, 'c2'), u('cardFoot', 2, 'c2'));
  const h = us.map(x => ({ hero: 300, block: 200, band: 80, cardHead: 90, row: 40, cardFoot: 20 })[x.kind]);
  const sheets = P.pcpPaginate(us, h, 1078);
  eq(sheets.length, 4, 'sheets');
  eq(sheets[0].map(s => s.i).join(','), '0,1', 'summary alone');
  eq(sheets[1][0].i, 2); ok(!sheets[1][0].cont, 'band original');
  eq(us[sheets[1][sheets[1].length - 1].i].kind, 'row', 'sheet 2 ends with a row');
  ok(sheets[2][0].i === 2 && sheets[2][0].cont, 'band repeated');
  ok(sheets[2][1].i === 3 && sheets[2][1].cont, 'card head repeated');
  eq(sheets[3][0].i, us.length - 4, 'next section on a new sheet');
  const rows = sheets.reduce((n, s) => n + s.filter(x => us[x.i].kind === 'row' && us[x.i].card === 'c1').length, 0);
  eq(rows, 30, 'every row once');
  sheets.forEach((s, k) => ok(s.reduce((t, x) => t + h[x.i], 0) <= 1078, 'sheet ' + k + ' fits'));
});

test('paginate: a card head never sits alone at the bottom of a sheet', () => {
  const us = [u('band', 1), u('cardHead', 1, 'c1'), u('row', 1, 'c1'), u('cardFoot', 1, 'c1'),
              u('cardHead', 1, 'c2'), u('row', 1, 'c2'), u('cardFoot', 1, 'c2')];
  const sheets = P.pcpPaginate(us, [100, 100, 800, 0, 50, 40, 10], 1078);
  eq(sheets.length, 2);
  eq(sheets[0].map(s => s.i).join(','), '0,1,2,3');
  ok(sheets[1][0].i === 0 && sheets[1][0].cont, 'band repeated');
  ok(sheets[1][1].i === 4 && !sheets[1][1].cont, 'c2 head moved, not a continuation');
});

test('paginate: a unit taller than a page sits alone; summary sheets repeat no band', () => {
  const s1 = P.pcpPaginate([u('block', 0), u('block', 0), u('block', 0)], [100, 2000, 100], 1078);
  eq(s1.map(s => s.map(x => x.i).join('+')).join('|'), '0|1|2');
  const us = [u('hero', 0), u('cardHead', 0, 'projects'), u('row', 0, 'projects'), u('row', 0, 'projects'), u('cardFoot', 0, 'projects')];
  const s2 = P.pcpPaginate(us, [900, 60, 100, 100, 20], 1078);
  eq(s2.length, 2);
  ok(s2[1][0].i === 1 && s2[1][0].cont, 'table head repeated');
  ok(!s2[1].some(x => us[x.i].kind === 'band' || us[x.i].kind === 'hero'), 'no band on summary continuation');
});

test('sheet html: footer with page numbers and range; continued twin when cont', () => {
  const m = M(), us = P.pcpUnits(m);
  const bi = us.findIndex(x => x.kind === 'band');
  const html = P.pcpSheetHtml(us, [{ i: bi, cont: true }], 2, 5, m);
  ok(html.includes('Page 2 of 5'), 'page'); ok(html.includes('18–21 Nov 2026'), 'range');
  ok(html.includes('continued'), 'cont twin'); ok(/class="pcp-sheet/.test(html), 'sheet');
  ok(typeof P.PCP_CSS === 'string' && P.PCP_CSS.includes('.pcp-sheet'), 'css');
});

test('a sheet is shorter than html2pdf\'s A4 page (1122 px): its page break never pads a whole blank page', () => {
  // html2pdf pads (page − top % page) before each sheet: a sheet exactly one page tall
  // gets a full blank page in front of it (13 pages for 7 sheets, seen 9 Dec).
  ok(P.PCP_SHEET_H >= 1100 && P.PCP_SHEET_H < 1122, 'sheet height ' + P.PCP_SHEET_H);
  eq(P.PCP_USABLE, P.PCP_SHEET_H - 44, 'usable = sheet - footer');
  ok(P.PCP_CSS.includes('height:' + P.PCP_SHEET_H + 'px'), 'css uses it');
});

test('by project: company rows say Warehouse / Not a project, not their name twice', () => {
  const rows = U().filter(x => x.kind === 'row' && x.card === 'projects').map(x => x.html);
  ok(rows.some(h => h.includes('Company stock<small>Warehouse</small>')), 'stock row');
  ok(rows.some(h => h.includes('Company overhead<small>Not a project</small>')), 'company row');
  ok(rows.some(h => h.includes('De Leon Residence<small>Project Control</small>')), 'project row');
});

// ── Final review fixes ─────────────────────────────────────────────
test('receipt attached reads the server\'s docs object; an empty {} is no receipt', () => {
  const m = M(), cards = m.sections.flatMap(s => s.cards);
  const items = cards.flatMap(c => c.items);
  ok(items.some(i => /receipt attached/.test(i.sub || '')), 'a purchase with a stored receipt says so');
  const sack = items.find(i => i.name === 'Sack');
  ok(sack && !/receipt attached/.test(sack.sub || ''), 'pu2 has docs {} — no receipt: ' + (sack && sack.sub));
});

test('a one-row card head never sits alone at the bottom of a sheet', () => {
  const u = [{ kind: 'band', section: 'd' }, { kind: 'cardHead', section: 'd', card: 'c1' }, { kind: 'row', section: 'd', card: 'c1' },
             { kind: 'cardFoot', section: 'd', card: 'c1' }, { kind: 'cardHead', section: 'd', card: 'c2' },
             { kind: 'row', section: 'd', card: 'c2' }, { kind: 'cardFoot', section: 'd', card: 'c2' }];
  const s = P.pcpPaginate(u, [100, 100, 800, 0, 30, 40, 10], 1078);
  const last = s[0][s[0].length - 1];
  ok(u[last.i].kind !== 'cardHead', 'sheet 1 ends with ' + u[last.i].kind + ' of ' + u[last.i].card);
  eq(JSON.stringify(s[1].filter(x => u[x.i].card === 'c2' && u[x.i].kind === 'cardHead').map(x => x.cont)), '[false]', 'c2 starts on sheet 2, not continued');
});

test('fonts: measured only after Inter has loaded (every weight, ₱ included); if it never loads, one system font for measuring and drawing', () => {
  ok(/fonts\.load\(/.test(SRC) && SRC.includes('₱'), 'fonts.load with the peso sign');
  ok(/fonts\.check\(/.test(SRC), 'checks it loaded');
  ok(/pcp-nofont/.test(SRC) && /\.pcp-nofont\{font-family:/.test(P.PCP_CSS), 'system-font fallback class');
});

test('a stale Daily report never wires the Download PDF button (quick date changes)', () => {
  const panel = CASH.slice(CASH.indexOf('async function reportPanel('), CASH.indexOf('function reportTable('));
  const call = panel.indexOf("RA.rpc('pur_cash_report'");
  ok(/const gen = \+\+ui\.reportGen/.test(panel.slice(0, call)), 'a generation is taken before the call');
  ok(/if \(gen !== ui\.reportGen\) return;/.test(panel.slice(call)), 'a stale answer stops');
  ok(panel.includes("pdf.textContent = 'Download PDF'"), 'label restored to a fixed text');
});

// ── Task 3: the button and the download ─────────────────────────────
const SRC = read('js/petty-cash-pdf.js');
const CASH = read('js/purchasing-admin-cash.js');

test('the PDF file only reads: pur_purchase, nothing written', () => {
  const calls = (SRC.match(/rpc\(\s*'([a-z_]+)'/g) || []).map(s => s.replace(/rpc\(\s*'/, '').replace("'", ''));
  ok(calls.length >= 1 && calls.every(c => c === 'pur_purchase'), 'rpc calls: ' + calls);
  ['.insert(', '.update(', '.upsert(', '.delete(', 'db.collection('].forEach(w => ok(!SRC.includes(w), 'no ' + w));
});

test('the PDF is saved with html2pdf, one sheet per page, no blank last page', () => {
  ok(SRC.includes('https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js'), 'same library as the receipt');
  ok(/addPage\(\)/.test(SRC) && /\.toContainer\(\)\.toCanvas\(\)\.toPdf\(\)/.test(SRC), 'each sheet drawn on its own page');
  ok(/function download\(/.test(SRC) && /download: download/.test(SRC), 'download exported');
});

test('Daily report has a Download PDF button after CSV, limited to 7 days', () => {
  const panel = CASH.slice(CASH.indexOf('async function reportPanel('), CASH.indexOf('function reportTable('));
  ok(panel.length > 0, 'reportPanel found');
  const csv = panel.indexOf('data-csv'), pdf = panel.indexOf('data-pdf');
  ok(csv > 0 && pdf > csv, 'data-pdf after data-csv');
  ok(panel.includes('>Download PDF<'), 'label');
  ok(panel.includes('PettyCashPdf.download('), 'calls download');
  ok(panel.includes('pcpRange('), 'checks the range');
  ok(panel.includes('Download PDF works for up to 7 days — use Print or CSV'), 'too-long reason');
  ok(panel.includes('Nothing spent from petty cash in these days'), 'empty reason');
  ok(panel.includes('Preparing…'), 'busy text');
});

test('admin.html loads the PDF file after the Cash file; npm test runs this suite', () => {
  const html = read('admin.html');
  const a = html.indexOf('js/purchasing-admin-cash.js?v='), b = html.indexOf('js/petty-cash-pdf.js?v=');
  ok(a > 0 && b > a, 'script order');
  ok(!html.includes('purchasing-admin-cash.js?v=20261126a'), 'Cash file version bumped');
  ['purchasing-admin-cash.js?v=20261217c', 'petty-cash-pdf.js?v=20261217b'].forEach(v => ok(!html.includes(v), 'old version ' + v));
  const c = html.indexOf('js/purchasing-admin-core.js?v=');
  ok(c > 0 && c < a, 'the Core file (reportGroups) loads first');
  ok(JSON.parse(read('package.json')).scripts.test.includes('node tests/petty-cash-pdf.test.js'), 'in npm test');
});

// ── Small items (owner, 9 Dec 2026) ────────────────────────────────
const one = (payments, purchases, spends, to) => {
  const closing = 5000 - payments.reduce((t, x) => t + x.amount, 0) - (spends || []).reduce((t, x) => t + x.amount, 0);
  return P.pcpModel({ buyer_id: 'b1', name: 'B', from: '2026-11-21', to: to || '2026-11-21', opening: 5000, closing: closing,
    days: [day('2026-11-21', { opening: 5000, closing: closing, payments: payments, spends: spends || [] })] }, purchases, '2026-11-21');
};
const CEMENT = { p1: { id: 'p1', supplier: 'Holcim', docs: {}, lines: [line(1, 'De Leon Residence', 'Cement', 10, 'bags', 1000)], charges: [] } };
const cem = (o) => pay(Object.assign({ purchase_id: 'p1', supplier: 'Holcim', projects: ['De Leon Residence'], items: ['Cement'] }, o));

test('one purchase paid twice the same day: its items listed once, one note, both methods', () => {
  const c = one([cem({ id: 'a', amount: 600 }), cem({ id: 'b', amount: 400, method: 'gcash' })], CEMENT).sections[0].cards[0];
  eq(c.items.filter(i => i.name === 'Cement').length, 1, 'cement listed once');
  eq(c.total, 1000, 'card total');
  eq(c.note, 'Paid in 2 payments · Holcim', 'note');
  ok(/Paid by Cash/.test(c.sub) && /Paid by GCash/.test(c.sub), 'both methods: ' + c.sub);
});

test('two part payments the same day: one Part payment note with their sum', () => {
  const c = one([cem({ id: 'a', amount: 300 }), cem({ id: 'b', amount: 200 })], CEMENT).sections[0].cards[0];
  eq(c.items.filter(i => i.name === 'Cement').length, 1, 'cement listed once');
  eq(c.note, 'Part payment ₱500.00 of ₱1,000.00 in 2 payments · Holcim', 'note');
});

test('a payment voided within the days is left out; the live one for the same purchase stays', () => {
  const c = one([cem({ id: 'a', amount: 1000, voided_on: '2026-11-21' }), cem({ id: 'b', amount: 1000 })], CEMENT).sections[0].cards[0];
  const cement = c.items.filter(i => i.name === 'Cement');
  eq(cement.length, 1, 'listed once'); ok(!cement[0].voided, 'the live one');
  eq(c.total, 1000, 'only the live payment');
});

test('a payment voided after the days and a live one for the same purchase stay apart', () => {
  const c = one([cem({ id: 'a', amount: 1000, voided_on: '2026-11-25' }), cem({ id: 'b', amount: 1000 })], CEMENT).sections[0].cards[0];
  const cement = c.items.filter(i => i.name === 'Cement');
  eq(cement.length, 2, 'listed for each');
  eq(cement.filter(i => i.voided).length, 1, 'one marked voided');
  eq(c.total, 2000, 'both counted on their day, like the Daily report');
});

test('paid more than the purchase total says so, never "Part payment ₱1,200.00 of ₱1,000.00"', () => {
  const c = one([cem({ id: 'a', amount: 1200 })], CEMENT).sections[0].cards[0];
  eq(c.note, 'Paid ₱1,200.00, more than the purchase total of ₱1,000.00 · Holcim', 'note');
});

test('How much petty cash is left is one block (at most the card\'s 7 lines), bar and ring split by kind', () => {
  const sec = U().filter(u => u.html.includes('How much petty cash is left'));
  eq(sec.length, 1, 'one unit'); eq(sec[0].kind, 'block', 'block');
  ['pcp-lrow', 'pcp-lcont', 'LEDGER_ONE_BLOCK', 'm.ledger'].forEach(s => ok(!SRC.includes(s), 'old long list left: ' + s));
  const html = P.pcpUnits(P.pcpModel(SHORT, PURCHASES, '2026-12-17')).find(u => u.html.includes('How much petty cash is left')).html;
  ['#2F5689', '#1F6F6B', '#B07A12', '#4E3F86'].forEach(c => ok(html.includes('background:' + c) && html.includes('stroke="' + c + '"'), 'bar and ring in ' + c));
  ok(!html.includes('pcp-bar-left'), 'nothing left: no green in the bar');
  ok(text(html).includes('0%'), 'ring 0% left');
  eq(JSON.stringify(P.KIND_COLOR), JSON.stringify(screen.DR_COLOR), 'the card\'s colours');
  eq(JSON.stringify(P.KIND_SHORT), JSON.stringify(screen.DR_SHORT), 'the card\'s words');
});

// ── Owner, 17 Dec 2026: the voided entries in her report ───────────
test('the owner\'s 17 Dec report: ₱4,000 received once, ₱249 paid, ₱965 returned, ₱3,751 left; one Dacs Delivery', () => {
  const m = P.pcpModel(REP17, {}, '2026-12-17');
  eq(JSON.stringify([m.received, m.paidOut, m.returns, m.left, m.pctLeft]), JSON.stringify([4000, 249, 965, 3751, 76]));
  eq(m.receivedOn.length, 1, 'received once');
  const s = m.sections[0];
  eq(s.cards.length, 1); eq(s.cards[0].items.length, 1, 'one Dacs Delivery'); eq(s.cards[0].total, 249);
  eq(JSON.stringify(s.breakdown), JSON.stringify({ materials: 0, overhead: 249, labor: 0 }));
  const all = text(P.pcpUnits(m).map(u => u.html).join(' '));
  ['Petty cash received ₱4,000.00 1 time · 17 Dec', 'Paid out · 1 day ₱249.00', 'Petty cash left ₱3,751.00 76% left', 'Spent today ₱249.00 17 Dec · 1 project',
   'Opening ₱965.00 + Money in ₱4,000.00 − Paid overhead −₱249.00 − Returned to the owner −₱965.00 Petty cash left ₱3,751.00',
   'Left ₱3,751.00', 'Overhead ₱249.00', 'Returned ₱965.00', '1 entry · 1 project', 'Total petty cash spent · 17 Dec 2026 ₱249.00',
   'Entries voided within these days are left out, and so are their voids.'].forEach(t => ok(all.includes(t), 'missing "' + t + '" in ' + all));
  ['₱8,000.00', '₱996.00', 'VOIDED', 'Voids', 'Correction'].forEach(t => ok(!all.includes(t), 'still shows ' + t));
});

test('a void of an entry from before the days stays as a Voids line, with a note', () => {
  const m = P.pcpModel(OLDVOID, {}, '2026-12-17');
  eq(JSON.stringify(m.walk.map(w => [w.sign, w.label, w.amount])), JSON.stringify([['−', 'Voids', 4000]]));
  ok(m.notes.includes('Voids are entries from before these days that were voided within them.'), 'note');
  ok(m.notes.includes('Entries voided within these days are left out, and so are their voids.'), 'the ₱300 one');
  eq(m.received, 0, 'the ₱300 received and voided the same day is left out');
});

test('project counts never count Company stock or Company overhead as projects', () => {
  const us = U();
  ok(us[0].html.includes('5 projects + company stock &amp; overhead · 3 days'), 'hero chip');
  ok(us[0].html.includes('21 Nov · 1 project<'), 'last-day card');
  const co = one([], {}, [{ id: 's', kind: 'overhead', amount: 50, label: 'Rent', place: 'Company overhead', split_group: null, voided_on: null }]);
  const cu = P.pcpUnits(co);
  ok(cu[0].html.includes('Company overhead · 1 day'), 'company only chip');
  ok(cu.some(u => /1 entry · Company overhead/.test(u.html)), 'breakdown meta');
  const quiet = P.pcpUnits(P.pcpModel(Object.assign({}, REP, { to: '2026-11-22' }), PURCHASES, '2026-11-25'));
  ok(quiet[0].html.includes('22 Nov · nothing spent'), 'a last day with nothing spent');
});

test('pcpWithin: a load that hangs fails with the given code; one that answers passes through', () => Promise.all([
  P.pcpWithin(new Promise(() => {}), 20, 'PDF_LIBRARY').then(() => { throw new Error('should fail'); }, e => eq(e.message, 'PDF_LIBRARY')),
  P.pcpWithin(Promise.resolve(5), 20, 'X').then(v => eq(v, 5)),
]));

test('the page and the PDF library loads have time limits', () => {
  ok(/pcpWithin\(loaded, \d+, 'PDF_LIBRARY'\)/.test(SRC), 'page load limited');
  ok(/return pcpWithin\(new Promise/.test(SRC), 'library load limited');
});

test('pcpFetchPurchases: one failure is null; when every purchase fails it stops with the first error', () => Promise.all([
  P.pcpFetchPurchases(['a', 'b'], async (n, x) => { if (x.p_purchase === 'a') throw new Error('NOT_FOUND'); return { id: 'b' }; })
    .then(r => { eq(r.a, null); eq(r.b.id, 'b'); }),
  P.pcpFetchPurchases(['a', 'b'], async () => { throw new Error('JWT expired'); })
    .then(() => { throw new Error('should stop'); }, e => eq(e.message, 'JWT expired')),
  P.pcpFetchPurchases([], async () => { throw new Error('never'); }).then(r => eq(Object.keys(r).length, 0)),
]).then(() => ok(/await pcpFetchPurchases\(pcpPurchaseIds\(rep\), opts\.rpc\)/.test(SRC), 'download uses it')));

Promise.all(pending).then(() => {
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall passed');
  process.exit(failed ? 1 : 0);
});
