// ════════════════════════════════════════════════════════════════════
// OFFICE-ENTERED REQUESTS (0136) TESTS: run with  node tests/office-entry.test.js
//
// Zero dependencies. The office types in a request a worker sent another
// way (Messenger); it is saved in the WORKER's name through the office's
// own save step. Guards:
//   S…  the shape of migration 0136 — office-only, the phone's checks, the
//       phone's own pr_submit_request untouched, retry-safe, who typed it;
//   NR… the form's pure half (js/requests-admin-new.js);
//   NR-UI… the form and the Queue button, read from the source files.
// The behaviour on a real database is checked by the OE section of
// supabase/tests/wr_readiness.pglite.mjs.
// Spec: docs/superpowers/specs/2026-12-14-office-entered-requests-design.md
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => { const p = path.join(ROOT, rel); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : ''; };

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(actual, expected, label) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error((label || '') + ' expected ' + b + ', got ' + a);
}

const M136_PATH = 'supabase/migrations/0136_office_entered_requests.sql';
const M136 = read(M136_PATH);
const M90 = read('supabase/migrations/0090_workmate_item_history.sql');
const strip = (s) => s.replace(/--.*$/gm, '');
function fnBlockOf(src, name) {
  const m = src.match(new RegExp('create or replace function ' + name + '\\s*\\([\\s\\S]*?\\n\\$\\$;', 'i'));
  return m ? m[0] : '';
}
const CODE = strip(M136);
const SUBMIT = fnBlockOf(CODE, 'pr_office_submit_request');

console.log('\noffice-entry: migration 0136');

test('S1 0136 exists and adds entered_by', () => {
  assert(M136.length > 0, 'missing ' + M136_PATH);
  assert(/alter table pr_requests add column if not exists entered_by uuid references profiles\(id\)/.test(CODE), 'no entered_by column');
});

test('S2 the phone\'s save step is untouched', () => {
  assert(!/function pr_submit_request\b/i.test(CODE), '0136 must not redefine pr_submit_request');
  assert(fnBlockOf(strip(M90), 'pr_submit_request').includes('pr_is_requester()'), '0090\'s phone function changed');
});

test('S3 pr_office_submit_request is office-only, definer, pinned', () => {
  assert(SUBMIT, 'no function pr_office_submit_request');
  assert(/security definer/i.test(SUBMIT), 'not SECURITY DEFINER');
  assert(/set search_path = public/i.test(SUBMIT), 'search_path not pinned');
  const guard = SUBMIT.indexOf('if not pr_is_office() then');
  assert(guard > 0, 'no pr_is_office() guard');
  assert(guard < SUBMIT.indexOf('insert '), 'the guard must come before the first insert');
  assert(SUBMIT.includes("'OFFICE_ONLY'"), 'no OFFICE_ONLY');
});

test('S4 the worker rule', () => {
  for (const s of ["role in ('worker', 'teamLeader')", "coalesce(p.status, 'active') = 'active'", 'coalesce(p.owner_id, p.id) =', "'NOT_A_WORKER'"]) {
    assert(SUBMIT.includes(s), 'missing: ' + s);
  }
});

test('S5 the phone\'s line checks are all there', () => {
  for (const s of ["'NO_LINES'", "'TOO_MANY_LINES'", '> 100', "'BAD_LINE'", "'BAD_QUANTITY'", '<> round(v_qty, 3)',
                   "'URGENT_NEEDS_REASON'", "'BAD_CATALOG_ITEM'", "'DESTINATION_CLOSED'", "'NOT_IN_TEAM'", "'BAD_OPERATION'"]) {
    assert(SUBMIT.includes(s), 'missing: ' + s);
  }
});

test('S6 retry-safe', () => {
  const lock = SUBMIT.indexOf("pg_advisory_xact_lock(hashtext('pr_op:'");
  const look = SUBMIT.indexOf('from pr_ops');
  const firstInsert = SUBMIT.indexOf('insert into pr_requests');
  assert(lock > 0 && look > lock && look < firstInsert, 'lock, then the pr_ops lookup, before the request insert');
  assert(/insert into pr_ops[\s\S]*'office_submit'/.test(SUBMIT), 'the answer is not stored as office_submit');
});

test('S7 who and for whom', () => {
  const ins = (SUBMIT.match(/insert into pr_requests \(([^)]*)\)\s*values \(([^)]*)\)/) || []);
  assert(ins.length, 'no pr_requests insert');
  const cols = ins[1].split(',').map(s => s.trim()), vals = ins[2].split(',').map(s => s.trim());
  assert(cols.includes('entered_by') && cols.includes('requester_id'), 'insert lacks entered_by / requester_id');
  eq(vals[cols.indexOf('requester_id')], 'p_worker', 'requester_id');
  eq(vals[cols.indexOf('entered_by')], 'v_uid', 'entered_by');
  assert(/v_uid uuid := auth\.uid\(\)/.test(SUBMIT), 'v_uid is not auth.uid()');
  assert(SUBMIT.includes("'entered_for', p_worker") && SUBMIT.includes("'entered_for_name', pr_person_name(p_worker)"), 'event detail');
});

test('S8 never stores phone-only fields', () => {
  for (const s of ['ref_kind', 'ref_id', 'intended_member_id']) assert(!SUBMIT.includes(s), 'mentions ' + s);
});

test('S9 pr_request_doc is 0090\'s plus one key', () => {
  const mine = fnBlockOf(M136, 'pr_request_doc'), orig = fnBlockOf(M90, 'pr_request_doc');
  assert(mine && orig, 'pr_request_doc missing');
  const lines = mine.split('\n');
  const at = lines.findIndex(l => l.includes("'entered_by_name'"));
  assert(at > 0 && lines.filter(l => l.includes("'entered_by_name'")).length === 1, 'the key must appear once');
  eq(lines[at].trim(), "'entered_by_name', case when r.entered_by is null then null else pr_person_name(r.entered_by) end,", 'the key line');
  assert(lines[at - 1].includes("'requester_name'"), 'the key must sit right after requester_name');
  assert(lines.filter((_, k) => k !== at).join('\n') === orig, '0136\'s pr_request_doc differs from 0090\'s by more than that one key');
});

test('S10 grants', () => {
  assert(CODE.includes('revoke all on function pr_office_submit_request(uuid, uuid, jsonb) from public, anon;'), 'revoke');
  assert(CODE.includes('grant execute on function pr_office_submit_request(uuid, uuid, jsonb) to authenticated;'), 'grant');
  assert(CODE.includes('revoke all on function pr_request_doc(uuid, boolean) from public, anon, authenticated;'), 'pr_request_doc stays internal');
});

// ── The form's pure half ────────────────────────────────────────────
console.log('\noffice-entry: the New request form (pure half)');

let nr = null;
try { nr = require('../js/requests-admin-new.js'); } catch (e) { nr = null; }
const NR = () => { assert(nr && typeof nr.validate === 'function', 'js/requests-admin-new.js does not export its pure half'); return nr; };
const cement = { id: 'c1', kind: 'material', name: 'Cement', spec: 'Portland, 40 kg', unit: 'bag', category: 'Masonry', active: true };
const filled = (o) => Object.assign(NR().rowFromItem(cement), { qty: '30' }, o);
const form = (o) => Object.assign({ workerId: 'w1', folderId: 'f1', workId: '', teamId: '', note: '', rows: [filled()] }, o);
const TODAY_KEY = '2026-12-14';
const msg = (f) => { const v = NR().validate(f, TODAY_KEY); return v.ok ? 'ok' : v.message; };

test('NR1 validate needs a worker, a project and at least one item', () => {
  eq(msg(form({ workerId: '' })), 'Pick who sent it.');
  eq(msg(form({ folderId: '' })), 'Pick the project.');
  eq(msg(form({ rows: [] })), 'Add at least one item.');
  eq(msg(form({ rows: Array.from({ length: 101 }, () => filled()) })), 'A request can have up to 100 items. Split it into two.');
  eq(msg(form({ rows: [Object.assign(NR().typedRow('material'), { qty: '1', description: 'Rebar tie', unit: ' ' })] })), 'Each item needs a description and a unit.');
  eq(msg(form()), 'ok');
});

test('NR2 quantity', () => {
  for (const q of ['1,000', '0', '1.2345', '', 'abc', '1000001']) {
    eq(msg(form({ rows: [filled({ qty: q })] })), 'Quantities must be more than 0, with up to 3 decimals.', JSON.stringify(q));
  }
  eq(msg(form({ rows: [filled({ qty: '2.5' })] })), 'ok');
});

test('NR3 urgent needs a reason and a needed-by day, not before today', () => {
  const urgentMsg = 'An urgent item needs a reason and a needed-by day.';
  eq(msg(form({ rows: [filled({ urgent: true, reason: '', neededBy: '2026-12-16' })] })), urgentMsg);
  eq(msg(form({ rows: [filled({ urgent: true, reason: 'Pour Monday', neededBy: '' })] })), urgentMsg);
  eq(msg(form({ rows: [filled({ urgent: true, reason: 'Pour Monday', neededBy: '2026-12-13' })] })), 'The needed-by day can\'t be before today.');
  eq(msg(form({ rows: [filled({ urgent: true, reason: 'Pour Monday', neededBy: TODAY_KEY })] })), 'ok');
  eq(msg(form({ rows: [filled({ urgent: false, reason: '', neededBy: '2020-01-01' })] })), 'ok', 'a needed-by day on a non-urgent row is ignored');
});

test('NR4 teamOptions lists only the worker\'s active teams; picks one only when there is one', () => {
  const t = (id, active, ids) => ({ id, name: 'Team ' + id, active, members: ids.map(w => ({ worker_id: w })) });
  const teams = [t('A', true, ['w1', 'w2']), t('B', true, ['w2']), t('C', false, ['w1']), t('D', true, [])];
  eq(NR().teamOptions(teams, 'w1'), { options: [{ id: 'A', name: 'Team A' }], picked: 'A' });
  eq(NR().teamOptions(teams, 'w2'), { options: [{ id: 'A', name: 'Team A' }, { id: 'B', name: 'Team B' }], picked: null });
  eq(NR().teamOptions(teams, 'w9'), { options: [], picked: null });
  eq(NR().teamOptions(null, 'w1'), { options: [], picked: null });
});

test('NR5 payload has the phone\'s shape', () => {
  const typed = Object.assign(NR().typedRow('tool'), { description: ' Trowel ', unit: 'pc ', qty: '1' });
  const p = NR().payload(form({ note: 'From Messenger', rows: [filled(), typed,
    filled({ urgent: true, reason: ' Pour Monday ', neededBy: '2026-12-16', qty: '2.5' })] }));
  eq(p.folder_id, 'f1'); eq(p.work_id, 'f1', 'work defaults to the project'); eq(p.team_id, null, 'empty team'); eq(p.note, 'From Messenger');
  eq(p.lines[0], { kind: 'material', catalog_item_id: 'c1', description: 'Cement', spec: 'Portland, 40 kg', unit: 'bag', category: 'Masonry', quantity: 30, urgent: false });
  eq(p.lines[1], { kind: 'tool', catalog_item_id: null, description: 'Trowel', spec: '', unit: 'pc', category: '', quantity: 1, urgent: false });
  eq(p.lines[2].urgent_reason, 'Pour Monday'); eq(p.lines[2].needed_by, '2026-12-16'); eq(p.lines[2].quantity, 2.5);
  const q = NR().payload(form({ workId: 'aw1', teamId: 't1' }));
  eq([q.work_id, q.team_id], ['aw1', 't1']);
});

test('NR6 weekLine follows the Saturday 12:00 noon Manila cutoff', () => {
  // Fri 18 Dec 2026, 18:00 Manila = 10:00 UTC.
  eq(NR().weekLine(Date.parse('2026-12-18T10:00:00Z'), []), 'This week\'s batch: cutoff Sat 19 Dec, 12:00 noon · buy Mon 21 Dec');
  // Sat 19 Dec 12:00 noon exactly has missed it.
  eq(NR().weekLine(Date.parse('2026-12-19T04:00:00Z'), []), 'This week\'s batch: cutoff Sat 26 Dec, 12:00 noon · buy Mon 28 Dec');
  // Sat 19 Dec 11:59 still makes it.
  eq(NR().weekLine(Date.parse('2026-12-19T03:59:00Z'), []), 'This week\'s batch: cutoff Sat 19 Dec, 12:00 noon · buy Mon 21 Dec');
  // The office moved that week's buying day.
  eq(NR().weekLine(Date.parse('2026-12-18T10:00:00Z'), [{ id: 'b', cutoff_at: '2026-12-19T04:00:00+00:00', purchase_on: '2026-12-22', delivery_on: '2026-12-24' }]),
     'This week\'s batch: cutoff Sat 19 Dec, 12:00 noon · buy Tue 22 Dec');
});

test('NR7 defaultNote and duplicateRow', () => {
  eq(NR().defaultNote('Ana Reyes'), 'Entered by the office (Ana Reyes) from Messenger.');
  eq(NR().defaultNote(''), 'Entered by the office from Messenger.');
  const t = (d, u) => Object.assign(NR().typedRow('material'), { description: d, unit: u });
  const rows = [filled(), filled(), t('Sand', 'bag'), t(' sand ', 'BAG'), t('Sand', 'cu.m'), t('', 'bag'), t('', 'bag')];
  eq(rows.map((_, i) => NR().duplicateRow(rows, i)), [false, true, false, true, false, false, false]);
});

test('NR8 errorText uses the form\'s sentences first', () => {
  const want = {
    OFFICE_ONLY: 'Only office accounts can enter requests.',
    NOT_A_WORKER: 'Pick an active worker or team leader.',
    DESTINATION_CLOSED: 'That project or work is completed or no longer exists. Pick another.',
    NOT_IN_TEAM: 'This worker is no longer in that team. Pick another team or No team.',
    NO_LINES: 'Add at least one item.',
    TOO_MANY_LINES: 'A request can have up to 100 items. Split it into two.',
    BAD_LINE: 'Each item needs a description and a unit.',
    BAD_QUANTITY: 'Quantities must be more than 0, with up to 3 decimals.',
    URGENT_NEEDS_REASON: 'An urgent item needs a reason and a needed-by day.',
    BAD_CATALOG_ITEM: 'One of the Catalogue items was switched off or changed kind. Pick it again.',
  };
  for (const [code, text] of Object.entries(want)) eq(NR().errorText({ message: code }), text, code);
  eq(NR().errorText({ message: 'NOT_FOUND' }), require('../js/requests-admin-core.js').errorMessage({ message: 'NOT_FOUND' }), 'core\'s sentence for other codes');
  assert(/^Something went wrong: /.test(NR().errorText({ message: 'boom' })), 'unknown code falls back to core');
});

test('NR9 findItems: active items of both kinds, every word somewhere in name, spec, unit, category, brand or aliases', () => {
  const it = (id, kind, name, extra) => Object.assign({ id, kind, name, spec: '', unit: 'pc', category: '', brand: null, aliases: [], active: true }, extra);
  const items = [
    it('1', 'material', 'Cement', { spec: 'Portland, 40 kg', unit: 'bag', brand: 'Republic' }),
    it('2', 'material', 'Tie wire', { spec: '#16', unit: 'kg', aliases: ['alambre'] }),
    it('3', 'tool', 'Angle grinder', { spec: '4 in', brand: 'Makita' }),
    it('4', 'material', 'Cement', { spec: 'White', unit: 'bag', active: false }),
    it('5', 'material', 'Cement board', { spec: '4x8', unit: 'sheet' }),
  ];
  const ids = (t, n) => NR().findItems(items, t, n).map(i => i.id);
  eq(ids(''), [], 'nothing typed, nothing listed');
  eq(ids('cement'), ['1', '5'], 'switched-off items are left out');
  eq(ids('ALAMBRE'), ['2'], 'a worker\'s own word');
  eq(ids('makita'), ['3'], 'brand, and tools too');
  eq(ids('cement bag'), ['1'], 'every word must match');
  eq(ids('cement', 1), ['1'], 'capped');
  eq(NR().findItems(null, 'x'), []);
});

// ── NR-UI: the form and the Queue button, read from the source ──────
const NEW_SRC = read('js/requests-admin-new.js');
const UI = NEW_SRC.slice(NEW_SRC.indexOf('Object.assign(RA, { newRequest: pure'));
const QUEUE = read('js/requests-admin-queue.js');
const ADMIN = read('admin.html');
const SV_SRC = read('js/split-view.js');
const block = (src, head, len) => { const i = src.indexOf(head); return i < 0 ? '' : src.slice(i, i + (len || 1500)); };

test('NR-UI-1 the Queue has the New request button and routes it to the form', () => {
  assert(/primary: \{ label: 'New request'/.test(QUEUE), 'primary button');
  const sel = block(QUEUE, 'onSelect: (id, panel, opts) => {', 700);
  assert(/id === NEW_ID[\s\S]{0,200}RA\.renderNewRequest\(panel/.test(sel), 'the pseudo id opens the form');
  assert(QUEUE.includes('No open requests. New ones appear here as soon as a worker sends them, or when the office enters one.'), 'empty text');
});

test('NR-UI-2 admin.html loads the form after the request view, with fresh cache-busters', () => {
  const detail = ADMIN.indexOf('js/requests-admin-detail.js?v=');
  // 20261219a: RA.officeName is shared with Materials Quotation (19 Dec 2026).
  const form = ADMIN.indexOf('<script src="js/requests-admin-new.js?v=20261219a"></script>');
  assert(detail > 0 && form > detail, 'script tag after requests-admin-detail.js');
  // requests-admin-queue.js and split-view.js again by Phone alerts (0147, 23 Dec 2026).
  for (const [f, v] of [['requests-admin-queue.js', '20261223a'], ['requests-admin-core.js', '20261214a'], ['split-view.js', '20261223a']])
    assert(ADMIN.includes('<script src="js/' + f + '?v=' + v + '"></script>'), f + ' cache-buster bumped');
});

test('NR-UI-3 one operation id per form; Save is off while saving', () => {
  const ui = UI.slice(UI.indexOf('function renderNewRequest('));
  eq((NEW_SRC.match(/crypto\.randomUUID\(\)/g) || []).length, 1, 'randomUUID calls');
  const open = ui.slice(0, ui.indexOf('async function save('));
  assert(/op: crypto\.randomUUID\(\)/.test(open), 'made when the form opens');
  const save = block(ui, 'async function save(', 1600);
  assert(!/randomUUID/.test(save), 'never inside the save handler');
  assert(/if \(st\.saving\) return;/.test(save) && /st\.saving = true;/.test(save), 'a second click while saving does nothing');
  assert(/p_op: st\.op/.test(save), 'every retry sends the same id');
  assert(/st\.saving \? ' disabled' : ''/.test(ui), 'the Save button is drawn disabled while saving');
});

test('NR-UI-4 a refusal keeps the rows and shows the plain sentence', () => {
  const save = block(UI, 'async function save(', 1600);
  const c = save.slice(save.indexOf('catch (e)'));
  assert(/st\.error = errorText\(e\)/.test(c), 'errorText');
  assert(!/rows\s*=\s*\[\]/.test(c) && !/\bst\s*=(?!=)/.test(c), 'the rows stay');
  assert(/st\.saving = false/.test(c), 'Save comes back');
});

test('NR-UI-5 completed projects are left out', () => {
  assert(/\.filter\(p => !p\.completed\)/.test(UI), 'not-completed projects only');
});

test('NR-UI-6 leaving with typed work asks first', () => {
  assert(UI.includes('Discard this request? The items you added will be lost.'), 'the sentence');
  assert(/SV\.guardClose\(panel, /.test(UI), 'the pop-up asks before ✕, Escape or a click outside');
  assert(/keep: true/.test(UI), 'a kept page');
});

test('NR-UI-7 a repeated item is flagged', () => {
  assert(/duplicateRow\(st\.rows, i\)[\s\S]{0,300}Already on this request/.test(UI), 'the warning line');
});

test('NR-UI-8 the note starts with the office account\'s name', () => {
  assert(/note: defaultNote\(/.test(UI), 'pre-filled');
  assert(/display_name/.test(UI), 'the signed-in account\'s display name');
});

test('NR-UI-9 the pop-up frame lets a page ask before ✕, Escape or a click outside close it', () => {
  assert(/function guardClose\(panel, fn\)/.test(SV_SRC), 'guardClose');
  assert(/root\.SplitView = Object\.assign\(\{\}, pure, \{[^}]*guardClose/.test(SV_SRC), 'exported');
  const click = block(SV_SRC, "pop.addEventListener('click'", 900);
  assert(/data-sv-close[^\n]*mayClose\(\)/.test(click), '✕ asks');
  assert(/data-sv-scrim[^\n]*mayClose\(\)/.test(click), 'a click outside asks');
  const k = block(SV_SRC, "document.addEventListener('keydown'", 1100);
  assert(/guarded\(\)[\s\S]{0,80}mayClose\(\)/.test(k), 'Escape asks');
});

test('NR10 outcomeUnknown: only an answer with a server code means nothing was saved', () => {
  // A Postgres code (P0001 refusals, a timeout 57014, …) or a PostgREST one means the server answered and its
  // transaction rolled back: nothing was written and the same operation id may be sent with corrected values.
  eq(NR().outcomeUnknown({ code: 'P0001', message: 'NOT_IN_TEAM' }), false, 'a refusal');
  eq(NR().outcomeUnknown({ code: '57014', message: 'canceling statement due to statement timeout' }), false, 'a timeout inside the database');
  eq(NR().outcomeUnknown({ code: 'PGRST202', message: 'Could not find the function' }), false, 'PostgREST');
  // No code: the answer never arrived (or a gateway gave up) — the request may or may not exist.
  eq(NR().outcomeUnknown({ message: 'TypeError: Failed to fetch', code: '' }), true, 'no answer');
  eq(NR().outcomeUnknown({ message: '' }), true, 'empty error');
  eq(NR().outcomeUnknown(new Error('boom')), true, 'a thrown error');
  eq(NR().outcomeUnknown(null), true, 'nothing');
});

test('NR11 staleRows: Catalogue rows whose item is gone, switched off or of another kind now', () => {
  const cat = [{ id: 'c1', kind: 'material', active: true }, { id: 'c2', kind: 'material', active: false }, { id: 'c3', kind: 'tool', active: true }];
  const row = (id, kind) => Object.assign(NR().typedRow(kind || 'material'), { catalog_item_id: id });
  const rows = [row('c1'), row('c2'), row('c3', 'material'), row('c9'), NR().typedRow('material'), row('c3', 'tool')];
  eq(NR().staleRows(rows, cat), [1, 2, 3]);
  eq(NR().staleRows([], cat), []);
  eq(NR().staleRows(rows, null), [0, 1, 2, 3, 5], 'no Catalogue: every Catalogue row is in doubt');
});

const DETAIL = read('js/requests-admin-detail.js');

test('NR-UI-12 no answer: the form locks and Try again sends exactly what was sent', () => {
  const save = block(UI, 'async function save(', 2600);
  assert(/const call = st\.sent \|\|/.test(save), 'a retry after no answer reuses the sent call');
  assert(/p_op: st\.op, p_worker: call\.p_worker, p_request: call\.p_request/.test(save), 'the call sends what was kept, not the form now');
  assert(/outcomeUnknown\(e\)[\s\S]{0,200}st\.sent = call/.test(save), 'no answer keeps the call');
  assert(/st\.sent = null/.test(save), 'a refusal unlocks it again');
  assert(/call\.who/.test(save) && !/formNow\(\)[^\n]*SV\.toast/.test(save), 'the toast names who it was sent for');
  assert(/<fieldset class="nr-lock"' \+ \(st\.sent \? ' disabled' : ''\)/.test(UI), 'nothing can be changed until it is checked');
  assert(UI.includes("No answer from the server, so we can\\'t tell whether the request was saved. Press Try again: it checks, and never saves it twice."), 'the sentence (as written in the source)');
  assert(/st\.sent \? root\.confirm\(UNSURE_CLOSE\)/.test(UI), 'closing asks differently while unsure');
  assert(/onClose: \(was\) => \{ ui\.selectedId = null; if \(was === NEW_ID\) load\(\); \}/.test(QUEUE), 'the Queue reloads after the form closes, so a saved request shows');
});

test('NR-UI-13 a switched-off Catalogue item: the form reloads the Catalogue and marks the row', () => {
  const save = block(UI, 'async function save(', 2600);
  assert(/BAD_CATALOG_ITEM[\s\S]{0,200}RA\.rpc\('pr_office_catalog'\)/.test(save), 'reloads the Catalogue');
  assert(/staleRows\(st\.rows, st\.catalog\)/.test(UI), 'rows checked against it');
  assert(UI.includes('Switched off in the Catalogue. Remove it, or type it in as an item not in the Catalogue.'), 'the row says so');
});

test('NR-UI-10 the Queue card says "Entered by office"', () => {
  const row = block(QUEUE, 'function rowOf(r, today)', 1400);
  assert(/r\.entered_by_name \? \{ text: 'Entered by office', tone: 'none' \}/.test(row), 'the chip');
  assert(/r\.requester_name \+ ' · ' \+ r\.project_name/.test(row), 'the card still names the worker');
});

test('NR-UI-11 the request pop-up says who typed it in', () => {
  assert(/detail\('Requested by', '<strong>' \+ esc\(req\.requester_name\) \+ '<\/strong>' \+\s*\(req\.entered_by_name \? ' · entered by ' \+ esc\(req\.entered_by_name\) \+ ' \(office\)' : ''\)\)/.test(DETAIL), 'beside Requested by');
  assert(/req\.entered_by_name \? 'Note' : 'Note from ' \+ esc\(req\.requester_name \|\| 'the worker'\)/.test(DETAIL), 'the note is the office\'s, not "Note from <worker>"');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFAILURES:\n  ' + failures.join('\n  ')); process.exit(1); }
