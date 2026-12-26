// ════════════════════════════════════════════════════════════════════
// SITE SUPERVISOR DAILY REPORT (0130):  node tests/site-report.test.js
//
// Zero dependencies; source-level checks. Sections (later tasks add more):
//   A. admin-create-user: only the main owner creates Supervisor accounts.
//   B. Words and labels (js/site-report-core.js).
//   C. Draft, validation, needs, error text, install guide.
//   D. Data layer and fences.
//   E. Sign-in, navigation and the page shell (admin.js, admin.html).
//   F. Supervisor screens (js/site-report-phone.js in a vm sandbox).
// ════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
function eq(a, b, label) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((label || '') + ' expected ' + y + ', got ' + x);
}

// ── A. admin-create-user: Supervisor accounts ───────────────────────
console.log('\nA. admin-create-user: Supervisor accounts');
const FN = read('supabase/functions/admin-create-user/index.ts');

test('A1 selects role, owner_id, status of the caller', () => ok(/select\("role, owner_id, status"\)/.test(FN)));
test('A2 supervisor refused unless main owner, with the exact message', () => {
  ok(FN.includes('Only the main owner can create a Supervisor account'));
  ok(/prof\.role === "owner"/.test(FN) && /prof\.owner_id == null/.test(FN) && /\(prof\.status \?\? "active"\) === "active"/.test(FN));
});
test('A3 supervisor owner_id is the caller, never body.ownerUid', () => {
  ok(/isSupervisor \? caller\.user\.id : \(body\.ownerUid \?\? null\)/.test(FN), 'owner_id must be the caller for a supervisor');
  eq((FN.match(/body\.ownerUid/g) || []).length, 1, 'body.ownerUid is read once, only on the non-supervisor side');
});
test('A3b supervisor needs kind admin', () => ok(/if \(isSupervisor\) \{[\s\S]{0,500}if \(kind !== "admin"\) return json\(\{ error: "invalid kind" \}, 400/.test(FN)));
test('A4 logs sr_role_events action created', () => {
  ok(/from\("sr_role_events"\)\.insert\(/.test(FN) && FN.includes('action: "created"'));
  ok(/owner_id: caller\.user\.id/.test(FN) && /by_user: caller\.user\.id/.test(FN) && /user_id: uid/.test(FN));
  ok(FN.indexOf('from("sr_role_events")') > FN.indexOf('from("profiles").upsert'), 'log is written after the profile upsert');
});
test('A5 staff still cannot create owners (unchanged)', () => ok(FN.includes('staff cannot create owners')));

// ── B. Words and labels ─────────────────────────────────────────────
console.log('\nB. Words and labels');
const SRC = require('../js/site-report-core.js');

test('B1 WORDS has every string listed in the plan, verbatim', () => {
  const W = SRC.WORDS;
  eq(W.tabs.supervisor, ['Today', 'Needs', 'History'], 'supervisor tabs');
  eq(W.tabs.office, ["Today's reports", 'Needs', 'History', 'Supervisors'], 'office tabs');
  eq(W.statuses, ['Not sent', 'Sent', 'Late', 'No work', 'No report expected today', 'Not sent: try again'], 'statuses');
  eq([W.title, W.send, W.noWork], ["Today's report", 'Send report', 'No work today'], 'title and buttons');
  eq(W.sections, ['Work done today', 'Photos', 'Workers today', 'Problems today', 'Deliveries, visitors and inspections', 'Safety',
    'Work planned for tomorrow', 'Who works tomorrow', 'What I need from the office'], 'sections');
  eq([W.addOther, W.correct, W.change, W.safetyQuestion], ['+ Add other work done', '✓ Correct', 'Change', 'Any accident or near-miss?'], 'misc');
  eq(W.workStates, ['Done', 'Ongoing', 'Not yet'], 'work states');
  eq(Object.values(SRC.REASONS), ['Rain', 'No materials', 'Waiting for permit', 'Client change', 'No workers', 'Other'], 'not-yet reasons');
  eq(Object.keys(SRC.REASONS), ['rain', 'no_materials', 'waiting_permit', 'client_change', 'no_workers', 'other'], 'reason codes');
  eq(Object.values(SRC.PROBLEM_TAGS), ['None', 'No materials', 'Waiting for permit', 'Other'], 'problem tags (Rain and Client change removed, owner 8 Dec)');
  eq(Object.keys(SRC.PROBLEM_TAGS), ['none', 'no_materials', 'waiting_permit', 'other'], 'tag codes');
  eq(SRC.PROBLEM_LABELS, { none: 'None', rain: 'Rain', no_materials: 'No materials', waiting_permit: 'Waiting for permit', client_change: 'Client change', other: 'Other' },
    'old reports still show Rain and Client change');
  eq(Object.values(SRC.NO_WORK_REASONS), ['Holiday', 'Rain', 'No crew', 'Other'], 'no-work reasons');
  eq(Object.keys(SRC.NO_WORK_REASONS), ['holiday', 'rain', 'no_crew', 'other'], 'no-work codes');
  eq(Object.values(SRC.NEED_TYPES), ['Permit / pullout', 'Delivery', 'Materials', 'Tools / equipment', 'Manpower', 'Client decision', 'Other'], 'need types');
  eq(Object.keys(SRC.NEED_TYPES), ['permit_pullout', 'delivery', 'materials', 'tools', 'manpower', 'client_decision', 'other'], 'need type codes');
  eq([W.askOffice, W.handleMyself], ['Ask the office for something', "I'll handle it"], 'needs words');
  eq(Object.values(SRC.NEED_STATUSES), ['Waiting for someone', 'Being handled', 'Done', "Can't", 'Cancelled'], 'need statuses');
  eq(Object.keys(SRC.NEED_STATUSES), ['waiting', 'handling', 'done', 'cant', 'cancelled'], 'need status codes');
  eq(W.doneThisWeek, 'Done this week');
  eq([W.whatToDoNow, W.replyToSupervisor, W.printDay, W.yesterday], ['What to do now', 'Reply to the supervisor', 'Print the day', '‹ Yesterday'], 'office page');
  eq(W.tiles, ['Sent', 'Late / not sent', 'Needs waiting', 'Sites with problems', 'Workers tomorrow'], 'tiles');
  eq(W.siteRemoved, '(site removed)');
});
test('B1b no peso or money word in WORDS', () => {
  ok(!/₱|peso|\bPHP\b|cost|price|amount|payment|profit/i.test(JSON.stringify(SRC.WORDS)));
});
test('B2 timeLabel 08:42Z -> 4:42 PM; 16:05Z -> 12:05 AM (Manila, plain space)', () => {
  eq(SRC.timeLabel('2026-12-05T08:42:00Z'), '4:42 PM');
  eq(SRC.timeLabel('2026-12-05T16:05:00Z'), '12:05 AM');
  eq(SRC.timeLabel('2026-12-05T04:00:00Z'), '12:00 PM');
  eq(SRC.timeLabel(null), '');
  eq(SRC.timeLabel('garbage'), '');
});
test('B3 statusChip for all five statuses and sent_late', () => {
  eq(SRC.statusChip({ status: 'sent', sent_at: '2026-12-05T08:42:00Z', sent_late: false }), { text: 'Sent 4:42 PM', tone: 'done' });
  eq(SRC.statusChip({ status: 'sent', sent_at: '2026-12-05T08:42:00Z', sent_late: true }), { text: 'Sent 4:42 PM · after due', tone: 'done' });
  eq(SRC.statusChip({ status: 'late' }), { text: 'Late', tone: 'red' });
  eq(SRC.statusChip({ status: 'not_sent' }), { text: 'Not sent', tone: 'gold' });
  eq(SRC.statusChip({ status: 'no_work' }), { text: 'No work', tone: 'none' });
  eq(SRC.statusChip({ status: 'not_expected' }), { text: 'No report expected today', tone: 'none' });
});

// ── C. Draft ────────────────────────────────────────────────────────
console.log('\nC. Draft');
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';
const OWN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', PRJ = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PHOTO = 'siteReports/' + OWN + '/pc/' + PRJ + '/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
const goodDraft = () => ({
  day: '2026-12-05', sendOp: 'op-1', pendingNeeds: [{ x: 1 }], previews: { a: 'blob:x' },
  work: [{ text: 'Pour slab', boq_item_id: 'b1', from_plan: true, state: 'done', reason: null, note: '' }],
  photos: [PHOTO],
  workers: { timed_in: [U1], added: [], removed: [] },
  problems: { tags: ['none'], note: '' }, visitors: [], safety: { incident: false, note: '' }, plan: [], crew: []
});
const fields = (d) => SRC.validate(d).map(e => e.field + '|' + e.message);

test('C1 newDraft from plan: from_plan true, state null; from existing report: body kept', () => {
  const start = { day: '2026-12-05', plan: [{ text: 'Plaster wall', boq_item_id: 'b9' }], timed_in: [{ worker_id: U1, name: 'Ana' }, U2], report: null };
  const d = SRC.newDraft(start);
  eq(d.work, [{ text: 'Plaster wall', boq_item_id: 'b9', from_plan: true, state: null, reason: null, note: '' }]);
  eq(d.workers.timed_in, [U1, U2]);
  eq([d.day, d.sendOp, d.pendingNeeds], ['2026-12-05', null, []]);
  const body = goodDraft(); delete body.sendOp; delete body.pendingNeeds; delete body.previews; body.kind = 'report';
  const d2 = SRC.newDraft({ day: '2026-12-05', plan: [{ text: 'X' }], timed_in: [U2], report: { body } });
  eq(d2.work, body.work);
  eq(d2.photos, [PHOTO]);
  eq([d2.sendOp, d2.pendingNeeds], [null, []]);
  const d3 = SRC.newDraft({ day: '2026-12-05', plan: [], timed_in: [], report: { body: { kind: 'no_work', day: '2026-12-05', reason: 'rain', note: '' } } });
  eq(d3.work, [], 'no-work body has no work lines to keep');
});
test('C2 plannedVsDone', () => {
  const w = [
    { from_plan: true, state: 'done' }, { from_plan: true, state: 'done' }, { from_plan: true, state: 'done' }, { from_plan: true, state: 'ongoing' },
    { from_plan: false, state: 'done' }, { from_plan: false, state: 'not_yet' }];
  eq(SRC.plannedVsDone(w), { planned: 4, plannedDone: 3, done: 4, ongoing: 1, notYet: 1 });
  eq(SRC.plannedVsDone([]), { planned: 0, plannedDone: 0, done: 0, ongoing: 0, notYet: 0 });
});
test('C3 validate: each message, and [] for a good draft', () => {
  eq(SRC.validate(goodDraft()), []);
  let d = goodDraft(); d.work[0].state = null;
  eq(fields(d), ['work|Mark every line Done, Ongoing or Not yet.']);
  d = goodDraft(); d.work[0].state = 'not_yet';
  eq(fields(d), ['work|Say why it was not done.']);
  d.work[0].reason = 'other';
  eq(fields(d), ['work|Add a short note.']);
  d.work[0].note = 'strike'; eq(fields(d), []);
  d = goodDraft(); d.photos = [];
  eq(fields(d), ['photos|Add at least one photo.']);
  d = goodDraft(); d.work = [];
  eq(fields(d), ['work|Add at least one line of work done.']);
  d = goodDraft(); d.problems.tags = ['none', 'other']; d.problems.note = 'x';
  eq(fields(d), ['problems|Pick None or the problems, not both.']);
  d = goodDraft(); d.problems.tags = ['other'];
  eq(fields(d), ['problems|Add a short note.']);
  d.problems.note = 'x'; eq(fields(d), []);
  d = goodDraft(); d.safety.incident = true;
  eq(fields(d), ['safety|Add a short note.']);
  d.safety.note = 'cut finger'; eq(fields(d), []);
  d = goodDraft(); d.problems.tags = ['bogus'];
  eq(fields(d).length, 1);
});
test('C3b validate mirrors the server limits', () => {
  const f = (mut) => { const d = goodDraft(); mut(d); return SRC.validate(d).map(e => e.field); };
  const lines = (n) => Array.from({ length: n }, () => ({ text: 'a', boq_item_id: null, from_plan: false, state: 'done', reason: null, note: '' }));
  eq(f(d => { d.work = lines(40); }), []);
  eq(f(d => { d.work = lines(41); }), ['work']);
  eq(f(d => { d.work[0].text = ' '; }), ['work']);
  eq(f(d => { d.work[0].text = 'a'.repeat(201); }), ['work']);
  eq(f(d => { d.work[0].note = 'a'.repeat(301); }), ['work']);
  eq(f(d => { d.work[0].state = 'not_yet'; d.work[0].reason = 'nope'; }), ['work']);
  eq(f(d => { d.photos = Array(6).fill(PHOTO); }), []);
  eq(f(d => { d.photos = Array(7).fill(PHOTO); }), ['photos']);
  eq(f(d => { d.workers.added = Array.from({ length: 31 }, () => ({ worker_id: null, name: 'A' })); }), ['workers']);
  eq(f(d => { d.workers.added = [{ worker_id: null, name: '' }]; }), ['workers']);
  eq(f(d => { d.workers.added = [{ worker_id: null, name: 'a'.repeat(81) }]; }), ['workers']);
  eq(f(d => { d.visitors = Array(11).fill('v'); }), ['visitors']);
  eq(f(d => { d.visitors = ['a'.repeat(201)]; }), ['visitors']);
  eq(f(d => { d.problems.note = 'a'.repeat(501); }), ['problems']);
  eq(f(d => { d.safety.note = 'a'.repeat(501); }), ['safety']);
  eq(f(d => { d.plan = Array.from({ length: 41 }, () => ({ text: 'a', boq_item_id: null })); }), ['plan']);
  eq(f(d => { d.plan = [{ text: '', boq_item_id: null }]; }), ['plan']);
  eq(f(d => { d.crew = Array.from({ length: 101 }, (_, i) => U1.slice(0, -3) + String(100 + i)); }), ['crew']);
});
test('C4 toBody drops UI fields (sendOp, pendingNeeds, previews) and keeps day', () => {
  const d = goodDraft(); d.visitors = ['  Inspector ', '   ']; d.work[0].state = 'done'; d.work[0].reason = 'rain';
  d.work.push({ text: ' Hack ', boq_item_id: null, from_plan: false, state: 'not_yet', reason: 'rain', note: ' wet ' });
  const b = SRC.toBody(d);
  eq(Object.keys(b), ['kind', 'day', 'work', 'photos', 'workers', 'problems', 'visitors', 'safety', 'plan', 'crew']);
  eq(b.kind, 'report'); eq(b.day, '2026-12-05');
  eq(b.work[0].reason, null, 'reason kept only for not_yet');
  eq(b.work[1], { text: 'Hack', boq_item_id: null, from_plan: false, state: 'not_yet', reason: 'rain', note: 'wet' });
  eq(b.visitors, ['Inspector']);
  ok(!('sendOp' in b) && !('pendingNeeds' in b) && !('previews' in b));
  eq(b.workers, { timed_in: [U1], added: [], removed: [] });
  eq(b.problems, { tags: ['none'], note: '', materials: '', permit: '' });
});
test('C4c Problems today: a box for the materials needed and the permit needed', () => {
  const p = (mut) => { const d = goodDraft(); d.problems = { tags: [], note: '', materials: '', permit: '' }; mut(d.problems); return d; };
  eq(fields(p(x => { x.tags = ['no_materials']; })), ['problems|Write the materials needed.']);
  eq(fields(p(x => { x.tags = ['no_materials']; x.materials = '  '; })), ['problems|Write the materials needed.']);
  eq(fields(p(x => { x.tags = ['no_materials']; x.materials = '20 bags cement'; })), []);
  eq(fields(p(x => { x.tags = ['waiting_permit']; })), ['problems|Write the permit needed.']);
  eq(fields(p(x => { x.tags = ['waiting_permit']; x.permit = 'Barangay permit'; })), []);
  eq(fields(p(x => { x.tags = ['no_materials', 'waiting_permit']; })), ['problems|Write the materials needed.', 'problems|Write the permit needed.']);
  eq(fields(p(x => { x.tags = ['no_materials']; x.materials = 'a'.repeat(301); })), ['problems|That is too long. Make it shorter.']);
  eq(fields(p(x => { x.tags = ['waiting_permit']; x.permit = 'a'.repeat(300); })), []);
  eq(fields(p(x => { x.tags = ['none']; x.materials = 'left over'; })), [], 'a box whose button is off is not checked');
  eq(fields(p(x => { x.tags = ['rain']; })).length, 1, 'Rain can no longer be picked');
  eq(fields(p(x => { x.tags = ['client_change']; })).length, 1, 'Client change can no longer be picked');
  // The body keeps a box's text only while its button is on.
  const d = p(x => { x.tags = ['no_materials']; x.materials = ' 20 bags cement '; x.permit = 'stale'; });
  eq(SRC.toBody(d).problems, { tags: ['no_materials'], note: '', materials: '20 bags cement', permit: '' });
  const d2 = p(x => { x.tags = ['waiting_permit', 'other']; x.permit = ' Barangay permit '; x.note = ' hauling '; x.materials = 'stale'; });
  eq(SRC.toBody(d2).problems, { tags: ['waiting_permit', 'other'], note: 'hauling', materials: '', permit: 'Barangay permit' });
});
test('C4d newDraft keeps the boxes and drops buttons that can no longer be picked', () => {
  const body = { kind: 'report', work: [], photos: [], workers: {}, problems: { tags: ['rain', 'no_materials', 'client_change'], note: 'n', materials: 'Sand', permit: '' } };
  eq(SRC.newDraft({ day: '2026-12-05', report: { body } }).problems, { tags: ['no_materials'], note: 'n', materials: 'Sand', permit: '' });
  eq(SRC.newDraft({ day: '2026-12-05', report: { body: { kind: 'report', problems: { tags: ['rain'], note: '' } } } }).problems, { tags: [], note: '', materials: '', permit: '' });
  eq(SRC.newDraft({ day: '2026-12-05', plan: [], timed_in: [] }).problems, { tags: [], note: '', materials: '', permit: '' });
});
test('C4e problemsText: one line for screens and prints, old tags included', () => {
  eq(SRC.problemsText({ tags: ['no_materials', 'waiting_permit'], note: '', materials: '20 bags cement', permit: 'Barangay permit' }),
    'No materials: 20 bags cement · Waiting for permit: Barangay permit');
  eq(SRC.problemsText({ tags: ['no_materials', 'other'], note: 'Truck broke down', materials: 'Sand' }), 'No materials: Sand · Other · Truck broke down');
  eq(SRC.problemsText({ tags: ['rain', 'client_change'], note: '' }), 'Rain · Client change', 'old reports keep their words');
  eq(SRC.problemsText({ tags: ['no_materials'], note: '' }), 'No materials', 'an old report with no box');
  eq(SRC.problemsText({ tags: ['none'], note: '' }), '');
  eq(SRC.problemsText({ tags: [], note: 'Just a note' }), 'Just a note');
  eq(SRC.problemsText(null), '');
  eq(SRC.problemsText({ tags: ['none'], materials: 'stale', permit: 'stale' }), '', 'a box without its button is not shown');
});
test('C4b toBody for a no-work day', () => {
  eq(SRC.toBody({ day: '2026-12-05', noWork: { reason: 'rain', note: ' wet ' } }), { kind: 'no_work', day: '2026-12-05', reason: 'rain', note: 'wet' });
  eq(SRC.validate({ day: '2026-12-05', noWork: { reason: 'other', note: '' } }).map(e => e.message), ['Add a short note.']);
  eq(SRC.validate({ day: '2026-12-05', noWork: { reason: 'rain', note: '' } }), []);
  eq(SRC.validate({ day: '2026-12-05', noWork: { reason: 'zzz', note: '' } }).length, 1);
});
test('C5 draftKey uses the server day passed in, never the device date', () => {
  eq(SRC.draftKey('u1', 'pc', 'p1', '2026-12-05'), 'sr-draft:u1:pc:p1:2026-12-05');
  const code = fs.readFileSync(path.join(__dirname, '..', 'js/site-report-core.js'), 'utf8');
  ok(!/toISOString\(\)\s*\.slice|new Date\(\)\.get|Date\.now/.test(code.replace(/\/\/.*$/gm, '')), 'no device date in the core');
});
test('C6 saveDraft returns false when storage.setItem throws; loadDraft round-trips', () => {
  const bad = { setItem() { throw new Error('quota'); }, getItem() { throw new Error('x'); } };
  eq(SRC.saveDraft(bad, 'k', { a: 1 }), false);
  eq(SRC.loadDraft(bad, 'k'), null);
  const mem = {}; const st = { setItem: (k, v) => { mem[k] = v; }, getItem: (k) => (k in mem ? mem[k] : null) };
  eq(SRC.saveDraft(st, 'k', { a: 1 }), true);
  eq(SRC.loadDraft(st, 'k'), { a: 1 });
  eq(SRC.loadDraft(st, 'missing'), null);
  mem.bad = '{nope'; eq(SRC.loadDraft(st, 'bad'), null);
  eq(SRC.saveDraft(null, 'k', {}), false);
  const circ = {}; circ.self = circ; eq(SRC.saveDraft(st, 'k2', circ), false);
});
test('C7 needLine and needDueSoon', () => {
  eq(SRC.needLine({ status: 'waiting' }), 'Waiting for someone');
  eq(SRC.needLine({ status: 'handling', handler: { name: 'Ana Reyes' } }), 'Being handled · Ana is on it');
  eq(SRC.needLine({ status: 'handling', handler: null }), 'Being handled');
  eq(SRC.needLine({ status: 'done', reply: 'Delivered' }), 'Done · Delivered');
  eq(SRC.needLine({ status: 'done', reply: '' }), 'Done');
  eq(SRC.needLine({ status: 'cant', reply: 'No stock' }), "Can't · No stock");
  eq(SRC.needLine({ status: 'cant', reply: null }), "Can't");
  eq(SRC.needLine({ status: 'cancelled' }), 'Cancelled');
  eq(SRC.needDueSoon({ status: 'waiting', needed_by: '2026-12-06' }, '2026-12-05'), true);
  eq(SRC.needDueSoon({ status: 'waiting', needed_by: '2026-12-07' }, '2026-12-05'), false);
  eq(SRC.needDueSoon({ status: 'waiting', needed_by: '2026-12-01' }, '2026-12-05'), true);
  eq(SRC.needDueSoon({ status: 'handling', needed_by: '2026-12-05' }, '2026-12-05'), false);
  eq(SRC.needDueSoon({ status: 'waiting', needed_by: '2027-01-01' }, '2026-12-31'), true, 'year end');
  eq(SRC.needDueSoon({ status: 'waiting', needed_by: '2026-03-01' }, '2026-02-28'), true, 'month end');
});
test('C8 errorText for every code above and an unknown error', () => {
  const T = {
    SUPERVISOR_ONLY: 'This page is for site supervisors.',
    NOT_YOUR_SITE: 'This site is no longer assigned to you. Ask the office.',
    DAY_CLOSED: "That day is over, so this report can't be sent any more. It stays on this phone.",
    PHOTO_REQUIRED: 'Add at least one photo.', REASON_REQUIRED: 'Give a reason.', NOTE_REQUIRED: 'Add a short note.',
    NEED_NOT_WAITING: 'Someone is already handling this, so it can no longer be cancelled.',
    NEED_NOT_HANDLING: 'Press "I\'ll handle it" first.', NEED_CLOSED: 'This need is already closed.',
    MAIN_OWNER_ONLY: 'Only the main owner can do this.', OFFICE_ONLY: 'Office accounts only.', OWNER_ONLY: 'Owner accounts only.',
    REPLY_EMPTY: 'Write a reply first.', BAD_NEED: 'Check the need: title, and a date within 60 days.',
    NOT_A_SITE: 'That site is not open for reports.', NOT_A_SUPERVISOR: 'That account is not an active supervisor.',
    BAD_DUE_TIME: 'Pick a due time between 12:00 PM and 11:00 PM.',
    BAD_REPORT: 'Something in the report is not right. Check it and try again.',
    BAD_OP: 'Something went wrong. Reload the page and try again.', NOT_FOUND: "That isn't there any more. Reload the page.",
    MATERIALS_REQUIRED: 'Write the materials needed.', PERMIT_REQUIRED: 'Write the permit needed.'
  };
  for (const c of Object.keys(T)) {
    eq(SRC.errorText({ message: c }), T[c], c + ' via message');
    eq(SRC.errorText({ code: c }), T[c], c + ' via code');
  }
  eq(SRC.errorText({ message: 'ERROR: NEED_CLOSED (P0001)' }), T.NEED_CLOSED, 'whole word inside text');
  const DEF = "Couldn't reach the office. Check your signal and try again.";
  eq(SRC.errorText(new Error('Failed to fetch')), DEF);
  eq(SRC.errorText(null), DEF);
  eq(SRC.errorText({ message: 'XNEED_CLOSEDX' }), DEF, 'not a whole word');
});
test('C8b every raise exception code in 0130, 0131 and 0132 has its own sentence', () => {
  const sql = read('supabase/migrations/0130_site_daily_report.sql') + read('supabase/migrations/0131_site_report_problem_boxes_email.sql') +
    read('supabase/migrations/0132_site_report_email_recipients.sql');
  const codes = [...new Set([...sql.matchAll(/raise exception '([A-Z_]+)'/g)].map(m => m[1]))];
  ok(codes.length >= 15, 'found the codes (' + codes.length + ')');
  const DEF = SRC.errorText({ message: 'zzz' });
  for (const c of codes) ok(SRC.errorText({ message: c }) !== DEF, c + ' falls to the default');
});
test('C9 showInstallGuide', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  const IPADOS = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
  eq(SRC.showInstallGuide({ ua: IPHONE, platform: 'iPhone', maxTouchPoints: 5, standalone: false, dismissed: false }), true);
  eq(SRC.showInstallGuide({ ua: IPHONE, platform: 'iPhone', maxTouchPoints: 5, standalone: true, dismissed: false }), false);
  eq(SRC.showInstallGuide({ ua: IPHONE, platform: 'iPhone', maxTouchPoints: 5, standalone: false, dismissed: true }), false);
  eq(SRC.showInstallGuide({ ua: ANDROID, platform: 'Linux armv8l', maxTouchPoints: 5, standalone: false, dismissed: false }), false);
  eq(SRC.showInstallGuide({ ua: IPADOS, platform: 'MacIntel', maxTouchPoints: 5, standalone: false, dismissed: false }), true);
  eq(SRC.showInstallGuide({ ua: IPADOS, platform: 'MacIntel', maxTouchPoints: 0, standalone: false, dismissed: false }), false, 'a real Mac');
  eq(SRC.showInstallGuide({}), false);
});
test('C10 photoPath shape matches the SQL regex of Task 4', () => {
  const p = SRC.photoPath(OWN, 'pc', PRJ, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  eq(p, PHOTO);
  ok(new RegExp('^siteReports/' + OWN + '/(pc|pm)/' + PRJ + '/[0-9a-f-]{36}\\.jpg$').test(p));
  ok(/'\^siteReports\/'/.test(read('supabase/migrations/0130_site_daily_report.sql')));
});

// ── D. Data layer and fences ────────────────────────────────────────
console.log('\nD. Data layer and fences');
const vm = require('vm');
const asyncTests = [];
function atest(name, fn) {
  asyncTests.push(Promise.resolve().then(fn).then(
    () => { passed++; console.log('  ok  ' + name); },
    (e) => { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }));
}
const DATA_REL = 'js/site-report-data.js';
const MIG130 = read('supabase/migrations/0130_site_daily_report.sql');
function dataSrc() { return read(DATA_REL); }

test('D1 every sr_ RPC in 0130 that is granted to authenticated has a wrapper here', () => {
  // sr_is_supervisor and sr_file_ok are storage-rule helpers, not app calls (ruling R6).
  const SKIP = new Set(['sr_is_supervisor', 'sr_file_ok']);
  const granted = [...MIG130.matchAll(/grant execute on function (sr_[a-z_]+)\([^)]*\) to authenticated;/g)]
    .map(m => m[1]).filter(n => !SKIP.has(n));
  ok(granted.length >= 20, 'parsed the grants (' + granted.length + ')');
  const src = dataSrc();
  for (const fn of granted) ok(src.includes("'" + fn + "'"), fn + ' has no wrapper in ' + DATA_REL);
});
test('D2 no other js/*.js file calls rpc(\'sr_ or names siteReports/', () => {
  const dir = path.join(__dirname, '..', 'js');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
  ok(files.length > 20, 'found the js files');
  for (const f of files) {
    if (f === 'site-report-data.js') continue;
    const src = read('js/' + f);
    ok(!/rpc\(\s*['"]sr_/.test(src), 'js/' + f + ' calls an sr_ function');
    // site-report-core.js builds the photo path (photoPath) and so names the folder; it never uploads.
    if (f === 'site-report-core.js') continue;
    ok(!src.includes('siteReports/'), 'js/' + f + ' names siteReports/');
  }
});
test('D3 site-report-data.js names no money table or money function', () => {
  const src = dataSrc();
  ok(src.length > 500, 'file exists');
  const m = src.match(/\b(expenses|payroll|purchases|project_budgets|overhead_expenses|_projSpent|_projEarned|_projMargin|_recognisedProfit)\b/);
  ok(!m, 'names a money symbol: ' + (m && m[0]));
});

function loadData(stub) {
  const sandbox = { sbClient: stub, crypto: { randomUUID: () => 'uuid-1' }, DacsReceipts: stub.DacsReceipts, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('js/site-report-core.js'), sandbox);
  vm.runInContext(dataSrc(), sandbox);
  return sandbox.SiteReportData;
}
atest('D4 send() calls rpc("sr_report_send", { p_op, p_system, p_project, p_body }) and rethrows the server error', async () => {
  const calls = [];
  let reply = { data: { id: 'r1' }, error: null };
  const D = loadData({ rpc: async (n, a) => { calls.push([n, a]); return reply; } });
  const body = { x: 1 };
  const out = await D.send('op1', 'pc', 'prj1', body);
  eq(out, { id: 'r1' });
  eq(calls[0], ['sr_report_send', { p_op: 'op1', p_system: 'pc', p_project: 'prj1', p_body: body }]);
  const err = { message: 'NEED_CLOSED', code: 'P0001' };
  reply = { data: null, error: err };
  let thrown = null;
  try { await D.send('op1', 'pc', 'prj1', body); } catch (e) { thrown = e; }
  ok(thrown === err, 'the server error object is rethrown as-is');
});
atest('D5 every other wrapper passes the SQL parameter names', async () => {
  const calls = [];
  const D = loadData({ rpc: async (n, a) => { calls.push([n, a]); return { data: 'ok', error: null }; } });
  const expect = [];
  const run = async (fn, args, name, rpcArgs) => { await D[fn](...args); expect.push([name, rpcArgs]); };
  await run('home', [], 'sr_home', {});
  await run('start', ['pm', 'p'], 'sr_report_start', { p_system: 'pm', p_project: 'p' });
  await run('report', ['r'], 'sr_report_get', { p_report: 'r' });
  await run('myHistory', ['2026-12-01'], 'sr_my_history', { p_before: '2026-12-01' });
  await run('raiseNeed', ['o', 'pc', 'p', { type: 't', title: 'ti', neededBy: '2026-12-09', note: 'n', photo: 'ph' }], 'sr_need_raise',
    { p_op: 'o', p_system: 'pc', p_project: 'p', p_type: 't', p_title: 'ti', p_needed_by: '2026-12-09', p_note: 'n', p_photo: 'ph' });
  await run('cancelNeed', ['o', 'n'], 'sr_need_cancel', { p_op: 'o', p_need: 'n' });
  await run('day', ['2026-12-05', true], 'sr_day', { p_day: '2026-12-05', p_full: true });
  await run('needsBoard', [], 'sr_needs_board', {});
  await run('takeNeed', ['o', 'n'], 'sr_need_take', { p_op: 'o', p_need: 'n' });
  await run('needDone', ['o', 'n', 'text'], 'sr_need_done', { p_op: 'o', p_need: 'n', p_reply: 'text' });
  await run('needCant', ['o', 'n', 'why'], 'sr_need_cant', { p_op: 'o', p_need: 'n', p_reason: 'why' });
  await run('reply', ['o', 'r', 'hi'], 'sr_reply', { p_op: 'o', p_report: 'r', p_text: 'hi' });
  await run('supervisorList', [], 'sr_supervisor_list', {});
  await run('assignSite', ['o', 'u', 'pc', 'p'], 'sr_assign_site', { p_op: 'o', p_user: 'u', p_system: 'pc', p_project: 'p' });
  await run('unassignSite', ['o', 'pc', 'p'], 'sr_unassign_site', { p_op: 'o', p_system: 'pc', p_project: 'p' });
  await run('setDueTime', ['17:30'], 'sr_set_due_time', { p_time: '17:30' });
  await run('emailSetup', [], 'sr_get_email_setup', {});
  await run('setEmailTo', [['a@x.ph']], 'sr_set_email_to', { p_emails: ['a@x.ph'] });
  await run('pushSave', [{ endpoint: 'e', keys: { p256dh: 'k', auth: 'a' } }, 'due'], 'sr_push_save', { p_endpoint: 'e', p_p256dh: 'k', p_auth: 'a', p_kind: 'due' });
  await run('pushRemove', ['e', 'due'], 'sr_push_remove', { p_endpoint: 'e', p_kind: 'due' });
  await run('pushHas', ['e', 'due'], 'sr_push_has', { p_endpoint: 'e', p_kind: 'due' });
  eq(calls, expect);
  // every RPC name and p_ key must exist in 0130 (or 0132, the email list)
  const MIGS = MIG130 + read('supabase/migrations/0132_site_report_email_recipients.sql');
  for (const [n, a] of calls) {
    const m = MIGS.match(new RegExp('create or replace function ' + n + '\\(([^)]*)\\)'));
    ok(m, n + ' is not defined in 0130 or 0132');
    for (const k of Object.keys(a)) ok(new RegExp('\\b' + k + '\\b').test(m[1]), n + ' has no parameter ' + k);
  }
});
atest('D6 photos: upload to uploads/ at the photoPath, sign for 600 s, new op ids', async () => {
  const log = [];
  const stub = {
    DacsReceipts: { compressToBlob: async (f) => ({ blob: f }) },
    storage: { from: (b) => ({
      upload: async (p, blob, o) => { log.push(['upload', b, p, blob, o]); return { error: null }; },
      createSignedUrl: async (p, s) => { log.push(['sign', b, p, s]); return { data: { signedUrl: 'https://x/' + p }, error: null }; }
    }) }
  };
  const D = loadData(stub);
  const OWN = '11111111-1111-4111-8111-111111111111', PRJ = '22222222-2222-4222-8222-222222222222';
  const p = await D.uploadPhoto(OWN, 'pc', PRJ, 'FILE');
  eq(p, 'siteReports/' + OWN + '/pc/' + PRJ + '/uuid-1.jpg');
  eq(log[0], ['upload', 'uploads', p, { blob: 'FILE' }, { contentType: 'image/jpeg', upsert: false }]);
  eq(await D.signedUrl(p), 'https://x/' + p);
  eq(log[1], ['sign', 'uploads', p, 600]);
  eq(D.newOp(), 'uuid-1');
  const bad = { message: 'denied' };
  const D2 = loadData({ DacsReceipts: stub.DacsReceipts, storage: { from: () => ({
    upload: async () => ({ error: bad }), createSignedUrl: async () => ({ data: null, error: bad }) }) } });
  for (const f of [() => D2.uploadPhoto(OWN, 'pc', PRJ, 'F'), () => D2.signedUrl('x')]) {
    let t = null; try { await f(); } catch (e) { t = e; }
    ok(t === bad, 'storage error rethrown as-is');
  }
});

// ── E. Sign-in, navigation and the page shell ──────────────────────
console.log('\nE. Sign-in and navigation');
const ADMIN_JS = read('js/admin.js');
const ADMIN_HTML = read('admin.html');
const NAV_SLICE = ADMIN_JS.slice(ADMIN_JS.indexOf('const PRIMARY_NAV = ['), ADMIN_JS.indexOf('function findPrimaryForView('));
function runNav({ role = 'staff', modules = null, ojt = false } = {}) {
  const sb = { window: { currentIsOjt: ojt, currentCanBuy: false, currentStockOn: false, currentToolsOn: false },
               currentUserRole: role, currentAllowedModules: modules };
  vm.createContext(sb);
  vm.runInContext(NAV_SLICE + '\nthis.__nav = _visibleNav();', sb);
  const sections = {};
  sb.__nav.forEach(p => { sections[p.id] = p.modules.map(m => m.view); });
  return { ids: sb.__nav.map(p => p.id), sections, nav: sb.__nav };
}

test('E1 ADMIN_ROLES includes supervisor', () => {
  ok(/const ADMIN_ROLES = \['owner', 'staff', 'supervisor'\];/.test(ADMIN_JS));
});
test('E2 supervisor sees only mysite; owner and staff see sitereports and never mysite', () => {
  eq(runNav({ role: 'supervisor' }).ids, ['mysite']);
  eq(runNav({ role: 'supervisor' }).sections.mysite, ['siteReport']);
  for (const role of ['owner', 'staff']) {
    const r = runNav({ role });
    ok(r.ids.includes('sitereports'), role + ' sees Daily Reports');
    ok(!r.ids.includes('mysite'), role + ' never sees Site Report');
    eq(r.sections.sitereports, ['dailyReports']);
  }
  for (const role of ['worker', 'teamLeader']) ok(!runNav({ role }).ids.includes('mysite') && !runNav({ role }).ids.includes('sitereports'), role);
  const mine = runNav({ role: 'owner' }).nav.find(p => p.id === 'sitereports');
  eq([mine.label, mine.sub, mine.defaultView], ['Daily Reports', 'Sites · Needs', 'dailyReports']);
  const sup = runNav({ role: 'supervisor' }).nav[0];
  eq([sup.label, sup.sub, sup.defaultView, sup.modules[0].icon], ['Site Report', 'Today · Needs · History', 'siteReport', 'clipboard-pen']);
  ok(runNav({ role: 'owner' }).ids.indexOf('sitereports') < runNav({ role: 'owner' }).ids.indexOf('users'), 'both entries sit before users');
});
test('E3 OJT staff and focused accounts follow the existing rules', () => {
  ok(!runNav({ role: 'staff', ojt: true }).ids.includes('sitereports'), 'OJT never sees Daily Reports');
  ok(!runNav({ role: 'staff', modules: ['pm'] }).ids.includes('sitereports'), 'focus pm: no Daily Reports');
  eq(runNav({ role: 'staff', modules: ['sitereports'] }).ids, ['sitereports']);
  eq(runNav({ role: 'owner', modules: ['sitereports'] }).ids, ['sitereports']);
  ok(!runNav({ role: 'owner', modules: ['mysite'] }).ids.includes('mysite'), 'a focus list cannot hand out Site Report');
  ok(!/'(mysite|sitereports)':/.test(ADMIN_JS.slice(ADMIN_JS.indexOf('const _FOCUS_SUBVIEWS = {'), ADMIN_JS.indexOf('// Q3 = B (0097)'))), 'no _FOCUS_SUBVIEWS entry');
});
test('E4 showDashboard returns for a supervisor before any office load', () => {
  const body = ADMIN_JS.slice(ADMIN_JS.indexOf('function showDashboard()'));
  const ret = body.indexOf("if (currentUserRole === 'supervisor') return;");
  ok(ret > 0, 'early return with the sr-mode class');
  ok(body.indexOf("getElementById('userEmail').textContent") < ret, 'after userEmail is set');
  for (const call of ['initExpensesModule()', 'loadProjects()', '_syncFeedbackBadgeEager()', "db.collection('appointments')"]) {
    ok(body.indexOf(call) > ret, call + ' comes after the return');
  }
  eq((ADMIN_JS.match(/currentUserRole !== 'supervisor' && typeof loadNotifications === 'function'/g) || []).length, 2, 'both loadNotifications call sites skip a supervisor');
  ok(!/\n\s+if \(typeof loadNotifications === 'function'\) loadNotifications\(\);/.test(ADMIN_JS), 'no unguarded loadNotifications call');
  ok(/if \(currentUserRole === 'supervisor'\) \{[^}]*switchView\('siteReport'\), 100\)/.test(ADMIN_JS), 'applyRoleBasedUI lands a supervisor on siteReport');
});
test('E5 admin.html guard forces siteReport for a supervisor and bounces the rest', () => {
  const guard = ADMIN_HTML.slice(ADMIN_HTML.indexOf('// Role guard'), ADMIN_HTML.indexOf('// Module-focus guard'));
  ok(/else if \(currentUserRole === 'supervisor'\) \{(?:\s*\/\/[^\n]*)*\s*if \(view !== 'siteReport'\) view = 'siteReport';\s*\}/.test(guard), 'supervisor forced onto siteReport');
  ok(/currentUserRole !== 'supervisor' && view === 'siteReport'\) view = 'dashboard'/.test(guard), 'everyone else bounced to dashboard');
  ok(/siteReport:\s+'Site Report'/.test(ADMIN_HTML) && /dailyReports:\s+'Daily Reports'/.test(ADMIN_HTML), 'TITLES');
});
test('E6 init lines, view divs, script tags in order, css link, apple tags', () => {
  ok(ADMIN_HTML.includes("if (view === 'siteReport' && typeof initSiteReport === 'function') initSiteReport(document.getElementById('siteReportView'));"));
  ok(ADMIN_HTML.includes("if (view === 'dailyReports' && typeof initDailyReports === 'function') initDailyReports(document.getElementById('dailyReportsView'));"));
  ok(/<div id="siteReportView"\s+class="content-view"/.test(ADMIN_HTML) && /<div id="dailyReportsView"\s+class="content-view"/.test(ADMIN_HTML));
  const tags = ['materials-quotation.js', 'site-report-core.js', 'site-report-data.js', 'site-report-phone.js', 'daily-reports-admin.js']
    .map(f => ADMIN_HTML.indexOf('<script src="js/' + f));
  ok(tags.every(i => i > 0) && tags.every((v, i) => i === 0 || v > tags[i - 1]), 'four tags after materials-quotation.js, in order');
  // Each file carries a cache-bust; the Problems boxes (8 Dec 2026) moved core and both screens on,
  // and the email list (0132) moved core, data and the office page on again.
  // The grouped site pickers (0133, 9 Dec 2026) moved the office page on again, and so did
  // the Supervisors tab redesign (9 Dec 2026).
  // The target completion bar (0134, 9 Dec 2026) moved core, the phone screen and the CSS on again,
  // and so did the quick report and the need alerts (0148, 24 Dec 2026), with the office page.
  ok(ADMIN_HTML.includes('js/site-report-data.js?v=20261208d'), 'site-report-data version for 0132');
  ok(ADMIN_HTML.includes('js/daily-reports-admin.js?v=20261224a'), 'daily-reports-admin version for the need alerts');
  for (const f of ['site-report-core', 'site-report-phone']) ok(ADMIN_HTML.includes('js/' + f + '.js?v=20261224a'), f + ' version for the quick report');
  ok(ADMIN_HTML.includes('css/site-report.css?v=20261224a'), 'site-report.css version for the quick report');
  ok(/<link rel="stylesheet" href="css\/site-report\.css\?v=\d{8}[a-z]">/.test(ADMIN_HTML), 'site-report.css linked with a cache-bust');
  ok(ADMIN_HTML.includes('<link rel="apple-touch-icon" href="icons/icon-192.png">'));
  ok(ADMIN_HTML.includes('<meta name="apple-mobile-web-app-capable" content="yes">'));
  ok(ADMIN_HTML.includes('<meta name="apple-mobile-web-app-title" content="DAC\'s">'));
  ok(fs.existsSync(path.join(__dirname, '..', 'icons/icon-192.png')), 'the icon exists');
  const css = read('css/site-report.css');
  ok(/body\.sr-mode/.test(css));
  for (const id of ['portalPrimaryTabs', 'portalModulesRow', 'consNotificationBell']) ok(css.includes('#' + id), id + ' hidden');
  ok(!/logoutBtnTop|portal-user-pill|userEmail/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'the account menu is not hidden');
});
test('E7 sign-in skips pur_me / stk_status / tl_status / ojt_me for a supervisor', () => {
  const start = ADMIN_JS.indexOf("if (currentUserRole !== 'supervisor') {\n                    // Purchasing (0097)");
  ok(start > 0, 'one supervisor guard opens the office lookups');
  const end = ADMIN_JS.indexOf("} catch (e) {\n                console.warn('Could not fetch user role:'");
  const block = ADMIN_JS.slice(start, end);
  for (const rpc of ['pur_me', 'stk_status', 'tl_status', 'ojt_me']) ok(block.includes("rpc('" + rpc + "')"), rpc + ' is inside the guard');
  const before = ADMIN_JS.slice(0, start);
  for (const rpc of ['pur_me', 'stk_status', 'tl_status', 'ojt_me']) ok(!before.includes("rpc('" + rpc + "')"), rpc + ' is not called before the guard');
  ok(ADMIN_JS.indexOf('_showEmployeeAgreementGate(user)') > end, 'the agreement gate still follows, for every non-owner role');
});

// ── F. Supervisor screens (js/site-report-phone.js, in a vm sandbox with a minimal DOM) ──
console.log('\nF. Supervisor screens');
const F_U1 = '11111111-1111-4111-8111-111111111111', F_U2 = '22222222-2222-4222-8222-222222222222';
const F_SITE_A = '33333333-3333-4333-8333-333333333333', F_SITE_B = '44444444-4444-4444-8444-444444444444';
const F_PHOTO = 'siteReports/' + F_U1 + '/pc/' + F_SITE_A + '/55555555-5555-4555-8555-555555555555.jpg';
const F_DAYKEY = '2026-12-06';
const fFlush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); };

function fHomeData(over) {
  return Object.assign({
    owner_id: F_U1, me: { id: F_U2, name: 'Ramon Cruz' }, day: F_DAYKEY, weekday: 6, expected: true,
    due_at: '2026-12-06T09:00:00Z', now: '2026-12-06T08:20:00Z',
    sites: [
      { system: 'pc', project_id: F_SITE_A, name: 'Sample Residence', status: 'not_sent', report_id: null, sent_at: null, sent_late: false },
      { system: 'pm', project_id: F_SITE_B, name: 'Mabalacat Kiosk', status: 'sent', report_id: 'r1', kind: 'report', sent_at: '2026-12-06T08:42:00Z', sent_late: false }
    ],
    needs: [], replies: []
  }, over || {});
}
function fStartData(over) {
  return Object.assign({
    site: { system: 'pc', project_id: F_SITE_A, name: 'Sample Residence' }, day: F_DAYKEY, due_at: '2026-12-06T09:00:00Z', status: 'not_sent',
    report: null, plan_from: '2026-12-05',
    plan: [{ text: 'Wall tiling - CR 1', boq_item_id: null }],
    boq_items: [{ id: 'b1', label: 'Wall tiles', group: 'Finishes' }],
    timed_in: [{ worker_id: F_U1, name: 'Juan' }], crew_choices: [{ id: F_U1, name: 'Juan', role: 'worker' }], needs_today: []
  }, over || {});
}
// A phone: sandbox + stub SiteReportData + a localStorage that can throw + a minimal DOM.
function fPhone(opts) {
  opts = opts || {};
  const log = [];
  const store = {};
  const sb = { console, Intl, setTimeout, clearTimeout };
  sb.window = sb; sb.globalThis = sb;
  sb.navigator = { userAgent: 'Mozilla/5.0 (Windows)', onLine: true };
  sb.document = { activeElement: null, getElementById: () => null, createElement: () => ({ style: {} }) };
  Object.defineProperty(sb, 'localStorage', {
    get() {
      if (opts.storageThrows) throw new Error('SecurityError');
      return {
        getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      };
    }
  });
  sb.scrollTo = () => {};
  let n = 0;
  const D = {
    newOp: () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'),
    home: async () => { log.push(['home']); return opts.home || fHomeData(); },
    start: async (s, p) => { log.push(['start', s, p]); return opts.start || fStartData(); },
    send: async (op, s, p, body) => {
      log.push(['send', op, s, p, body]);
      if (opts.sendFails && opts.sendFails.length) { const f = opts.sendFails.shift(); if (f) throw f; }
      return { report_id: 'r9', status: 'sent', sent_at: '2026-12-06T08:42:00Z' };
    },
    raiseNeed: async (op, s, p, nd) => { log.push(['raiseNeed', op, s, p, nd]); return { id: 'n1' }; },
    cancelNeed: async (op, id) => { log.push(['cancelNeed', op, id]); return {}; },
    report: async (id) => { log.push(['report', id]); return { id, kind: 'report', day: F_DAYKEY, body: opts.reportBody || {}, site: { name: 'X' } }; },
    myHistory: async () => { log.push(['myHistory']); return { days: [] }; },
    uploadPhoto: async (owner, s, p, file) => { log.push(['uploadPhoto', owner, s, p]); if (opts.uploadFails) throw opts.uploadFails; return F_PHOTO; },
    signedUrl: async () => 'https://x/y.jpg', pushSave: async () => ({}), pushRemove: async () => ({}), pushHas: async () => false
  };
  sb.SiteReportData = D;
  vm.createContext(sb);
  vm.runInContext(read('js/site-report-core.js'), sb, { filename: 'site-report-core.js' });
  vm.runInContext(read('js/site-report-phone.js'), sb, { filename: 'site-report-phone.js' });
  const host = { innerHTML: '', handlers: {}, addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }, querySelector() { return null; }, querySelectorAll() { return []; } };
  const fire = async (type, dataset, extra) => {
    const t = Object.assign({
      dataset: dataset, value: '', closest(sel) { const a = sel === '[data-act]' ? 'act' : sel === '[data-f]' ? 'f' : null; return a && this.dataset[a] != null ? this : null; },
      getAttribute(k) { return this.dataset[k.replace('data-', '')]; }
    }, extra || {});
    await Promise.all((host.handlers[type] || []).map((f) => f({ target: t, preventDefault() {} })));
    await fFlush();
  };
  return {
    sb, host, log, store,
    start: async () => { await sb.initSiteReport(host); await fFlush(); },
    tap: (act, data) => fire('click', Object.assign({ act: act }, data || {})),
    type: (f, value) => fire('input', { f: f }, { value: value }),
    pick: (f, value) => fire('change', { f: f }, { value: value }),
    files: (act) => fire('change', { act: act }, { files: [{ name: 'a.jpg' }, ]})
  };
}
// Fill a minimal good report on the Sample Residence page.
async function fFillGood(p) {
  await p.tap('open', { site: '0' });
  await p.tap('ws', { i: '0', v: 'done' });
  await p.files('photo');
}

atest('F1 home draws one card per site with the status chip text and Due 5:00 PM', async () => {
  const p = fPhone(); await p.start();
  const html = p.host.innerHTML;
  eq((html.match(/data-site-card/g) || []).length, 2, 'two site cards');
  ok(html.includes('Sample Residence') && html.includes('Mabalacat Kiosk'));
  ok(html.includes('>Not sent<'), 'chip: Not sent');
  ok(html.includes('Sent 4:42 PM'), 'chip: Sent 4:42 PM');
  ok(html.includes('Due 5:00 PM'), 'Due 5:00 PM');
  ok(html.includes('No work today'), 'No work today link');
  ok(html.includes('Today') && html.includes('Needs') && html.includes('History'), 'tabs');
  ok(html.includes('Ask the office for something'), 'ask the office');
});
atest('F2 send order: raiseNeed for each pending need before send; ops reused on retry', async () => {
  const p = fPhone({ sendFails: [new TypeError('Failed to fetch'), null] }); await p.start();
  await fFillGood(p);
  await p.tap('need-form');
  await p.type('nf.title', 'Pullout permit');
  await p.pick('nf.type', 'permit_pullout');
  await p.type('nf.neededBy', '2026-12-08');
  await p.tap('need-add');
  await p.tap('send');
  let calls = p.log.filter((c) => c[0] === 'raiseNeed' || c[0] === 'send');
  eq(calls.map((c) => c[0]), ['raiseNeed', 'send'], 'raiseNeed first, then send');
  eq(calls[0][4].title, 'Pullout permit'); eq(calls[0][4].type, 'permit_pullout'); eq(calls[0][4].neededBy, '2026-12-08');
  await p.tap('send');
  calls = p.log.filter((c) => c[0] === 'raiseNeed' || c[0] === 'send');
  eq(calls.map((c) => c[0]), ['raiseNeed', 'send', 'raiseNeed', 'send'], 'the retry raises again, then sends');
  eq(calls[2][1], calls[0][1], 'need op reused');
  eq(calls[3][1], calls[1][1], 'send op reused');
  ok(p.host.innerHTML.includes('Sent 4:42 PM'), 'success shows Sent 4:42 PM');
  eq(Object.keys(p.store).length, 0, 'draft deleted after success');
});
atest('F3 failed send keeps the draft and shows "Not sent: try again"', async () => {
  const p = fPhone({ sendFails: [new TypeError('Failed to fetch')] }); await p.start();
  await fFillGood(p);
  await p.tap('send');
  ok(p.host.innerHTML.includes('Not sent: try again'), 'Not sent: try again');
  ok(p.host.innerHTML.includes("Couldn't reach the office"), 'errorText shown');
  const key = 'sr-draft:' + F_U2 + ':pc:' + F_SITE_A + ':' + F_DAYKEY;
  ok(p.store[key], 'draft kept on the phone');
  eq(JSON.parse(p.store[key]).work[0].state, 'done');
  ok(!/data-act="send"[^>]*disabled/.test(p.host.innerHTML), 'can try again');
});
atest('F4 DAY_CLOSED disables Send and keeps the draft (Review Focus 1)', async () => {
  const p = fPhone({ sendFails: [Object.assign(new Error('DAY_CLOSED'), { code: 'DAY_CLOSED' })] }); await p.start();
  await fFillGood(p);
  await p.tap('send');
  ok(p.host.innerHTML.includes("That day is over, so this report can't be sent any more."), 'DAY_CLOSED sentence');
  ok(/data-act="send"[^>]*disabled/.test(p.host.innerHTML), 'Send disabled');
  ok(Object.keys(p.store).length === 1, 'draft stays');
  const before = p.log.filter((c) => c[0] === 'send').length;
  await p.tap('send');
  eq(p.log.filter((c) => c[0] === 'send').length, before, 'a disabled Send sends nothing');
});
atest('F5 throwing localStorage shows the banner and typing still updates the draft (Review Focus 3)', async () => {
  const p = fPhone({ storageThrows: true }); await p.start();
  await p.tap('open', { site: '0' });
  ok(p.host.innerHTML.includes("This phone can't save drafts right now. Keep the page open until you send."), 'banner');
  await p.tap('ws', { i: '0', v: 'ongoing' });
  await p.type('work.0.text', 'Wall tiling - CR 1 (second coat)');
  await p.files('photo');
  await p.tap('send');
  const s = p.log.filter((c) => c[0] === 'send');
  eq(s.length, 1, 'sent');
  eq(s[0][4].work[0].text, 'Wall tiling - CR 1 (second coat)', 'typed text reached the body');
  eq(s[0][4].work[0].state, 'ongoing');
});
atest('F6 empty boq_items and timed_in draw without error (Review Focus 5)', async () => {
  const p = fPhone({ start: fStartData({ boq_items: [], timed_in: [], crew_choices: [], plan: [] }), home: fHomeData({ sites: [], needs: undefined, replies: undefined }) });
  await p.start();
  ok(p.host.innerHTML.length > 0, 'home draws with no sites');
  const q = fPhone({ start: fStartData({ boq_items: [], timed_in: [], crew_choices: [], plan: [] }) });
  await q.start();
  await q.tap('open', { site: '0' });
  ok(q.host.innerHTML.includes('0 timed in'), '0 timed in');
  ok(q.host.innerHTML.includes('Send report'), 'page drawn');
  await q.tap('work-add');
  await q.tap('change-workers');
  ok(q.host.innerHTML.includes('Send report'), 'change panel drawn');
});
test('F7 site-report-phone.js calls no sbClient directly (only SiteReportData)', () => {
  const src = read('js/site-report-phone.js').replace(/\/\/[^\n]*/g, '');
  ok(!/sbClient|\.rpc\(|\.storage\b|supabase/i.test(src), 'no direct server call');
  ok(/SiteReportData/.test(src), 'goes through SiteReportData');
  ok(!/toISOString\(\)\.slice\(0,\s*10\)/.test(src), 'no UTC date key');
});

atest('F8 Edit report after a send in the same session brings the form back', async () => {
  const p = fPhone(); await p.start();
  await fFillGood(p);
  await p.tap('send');
  ok(p.host.innerHTML.includes('Sent 4:42 PM') && p.host.innerHTML.includes('data-act="edit"'), 'sent view with Edit report');
  ok(!p.host.innerHTML.includes('data-act="send"'), 'no form while sent');
  await p.tap('edit');
  ok(p.host.innerHTML.includes('data-act="send"'), 'the form is back');
  ok(!p.host.innerHTML.includes('Sent 4:42 PM'), 'sent card gone');
  await p.tap('ws', { i: '0', v: 'ongoing' });
  await p.files('photo');
  await p.tap('send');
  const s = p.log.filter((c) => c[0] === 'send');
  eq(s.length, 2, 'second send goes through the same path');
  ok(s[1][1] !== s[0][1], 'a new op for the edit');
  eq(s[1][4].work[0].state, 'ongoing');
});
atest('F9 server text is escaped: site name and need title', async () => {
  const bad = '<img src=x onerror=alert(1)>';
  const need = { id: 'n1', title: 'say "hi" <b>x</b>', status: 'waiting', needed_by: '2026-12-08', site: { name: bad }, handler: null };
  const p = fPhone({ home: fHomeData({ sites: [{ system: 'pc', project_id: F_SITE_A, name: bad, status: 'not_sent' }], needs: [need] }) });
  await p.start();
  ok(!p.host.innerHTML.includes('<img'), 'no raw <img element');
  ok(p.host.innerHTML.includes('&lt;img src=x onerror=alert(1)&gt;'), 'site name escaped');
  ok(p.host.innerHTML.includes('say &quot;hi&quot; &lt;b&gt;x&lt;/b&gt;'), 'need title escaped');
  await p.tap('tab', { v: 'needs' });
  ok(!p.host.innerHTML.includes('<b>x'), 'escaped on the Needs tab too');
});
atest('F10 No-work sheet sends no_work once the reason is picked; cancel-need only while waiting', async () => {
  const p = fPhone({ home: fHomeData({ needs: [{ id: 'nw1', title: 'A', status: 'waiting', needed_by: '2026-12-08', site: { name: 'S' } },
    { id: 'nh1', title: 'B', status: 'handling', needed_by: '2026-12-08', site: { name: 'S' }, handler: { name: 'Ana Reyes' } }] }) });
  await p.start();
  await p.tap('nowork', { site: '0' });
  await p.tap('nw-send');
  eq(p.log.filter((c) => c[0] === 'send').length, 0, 'nothing sent without a reason');
  await p.tap('nw-reason', { v: 'rain' });
  await p.tap('nw-send');
  const s = p.log.filter((c) => c[0] === 'send');
  eq(s.length, 1);
  eq(s[0][4], { kind: 'no_work', day: '2026-12-06', reason: 'rain', note: '' });
  await p.tap('tab', { v: 'needs' });
  eq((p.host.innerHTML.match(/data-act="cancel-need"/g) || []).length, 1, 'cancel only on the waiting need');
  await p.tap('cancel-need', { id: 'nw1' });
  eq(p.log.filter((c) => c[0] === 'cancelNeed').length, 1);
});

// ── G. Office page (js/daily-reports-admin.js in a vm sandbox) ──────
console.log('\nG. Office page');
const G_SITE_A = '66666666-6666-4666-8666-666666666666', G_SITE_B = '77777777-7777-4777-8777-777777777777';
const G_SITE_C = '88888888-8888-4888-8888-888888888888', G_SITE_D = '99999999-9999-4999-8999-999999999999';
const G_PHOTOS = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'siteReports/' + F_U1 + '/pc/' + G_SITE_A + '/aaaaaaaa-aaaa-4aaa-8aaa-00000000000' + i + '.jpg');
function gSite(over) {
  return Object.assign({
    system: 'pc', project_id: G_SITE_A, name: 'Sample Residence', supervisor: { id: F_U2, name: 'Ramon Cruz' }, status: 'sent',
    report_id: 'rep-a', kind: 'report', sent_at: '2026-12-05T08:42:00Z', edited_at: null, sent_late: false,
    work: ['Wall tiling'], problems: ['rain'], safety: { incident: false, note: '' }, plan: ['Ceiling boards'], crew_count: 9,
    no_work: null, timed_in_count: 8, last_report_day: '2026-12-05', needs_waiting: 1,
    report: { id: 'rep-a', kind: 'report', body: { work: [
      { text: 'Wall tiling', from_plan: true, state: 'done' }, { text: 'Ceiling', from_plan: true, state: 'ongoing' }, { text: 'Electrical', from_plan: true, state: 'not_yet' }] } }
  }, over || {});
}
function gDay(over) {
  return Object.assign({
    day: '2026-12-05', expected: true, due_at: '2026-12-05T09:00:00Z', now: '2026-12-05T10:00:00Z',
    tiles: { sent: 1, late_or_not_sent: 2, no_work: 1, needs_waiting: 2, sites_with_problems: 1, workers_tomorrow: 9 },
    sites: [
      gSite({ system: 'pc', project_id: G_SITE_B, name: 'De Leon Residence', status: 'late', report_id: null, kind: null, sent_at: null, report: undefined, problems: [], needs_waiting: 0 }),
      gSite({ system: 'pm', project_id: G_SITE_C, name: 'Angeles Warehouse', status: 'not_sent', report_id: null, kind: null, sent_at: null, report: undefined, problems: [], needs_waiting: 0 }),
      gSite(),
      gSite({ system: 'pm', project_id: G_SITE_D, name: '(site removed)', status: 'no_work', report_id: 'rep-d', kind: 'no_work', no_work: { reason: 'rain', note: '' }, report: undefined, problems: [], needs_waiting: 0 })
    ]
  }, over || {});
}
function gNeed(over) {
  return Object.assign({
    id: 'n1', site: { name: 'Sample Residence' }, raised_by: { name: 'Ramon Cruz' }, need_type: 'delivery', title: 'Sand 3 cu.m', needed_by: '2026-12-09',
    note: null, status: 'waiting', handler: null, reply: null, due_soon: false
  }, over || {});
}
function gPage(opts) {
  opts = opts || {};
  const log = [];
  const sb = { console, Intl, Map, setTimeout, clearTimeout };
  sb.window = sb; sb.globalThis = sb;
  sb.navigator = { userAgent: 'x', onLine: true };
  let n = 0;
  const written = [];
  sb.open = () => { log.push(['open']); return opts.noWindow ? null : { document: { write: (h) => written.push(h), open() {}, close() {} } }; };
  sb.confirm = (m) => { log.push(['confirm', m]); return opts.confirm !== false; };
  const D = {
    newOp: () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'),
    day: async (d, full) => { log.push(['day', d, full]); return opts.dayData ? opts.dayData(d) : gDay(); },
    needsBoard: async () => { log.push(['needsBoard']); return opts.board || { waiting: [], handling: [], done_week: [] }; },
    report: async (id) => { log.push(['report', id]); return { id, kind: 'report', day: '2026-12-05', sent_at: '2026-12-05T08:42:00Z', sent_by: { name: 'Ramon Cruz' },
      body: opts.reportBody || { work: [], photos: G_PHOTOS, problems: { tags: [], note: '' }, plan: [], crew: [], workers: {} }, needs: [], replies: [], names: {}, site: { name: 'Sample Residence' } }; },
    signedUrl: async (p) => { log.push(['signedUrl', p]); return 'https://x/' + p.slice(-9); },
    takeNeed: async (op, id) => { log.push(['takeNeed', op, id]); return {}; },
    needDone: async (op, id, r) => { log.push(['needDone', op, id, r]); return {}; },
    needCant: async (op, id, r) => { log.push(['needCant', op, id, r]); return {}; },
    reply: async (op, id, t) => { log.push(['reply', op, id, t]); return {}; },
    supervisorList: async () => {
      log.push(['supervisorList']);
      if (opts.supImpl) return opts.supImpl(log.filter((x) => x[0] === 'supervisorList').length);
      if (opts.supRefused) { const e = new Error('MAIN_OWNER_ONLY'); e.code = 'P0001'; throw e; }
      return { due_time: '17:00', supervisors: [{ id: F_U2, name: 'Ramon Cruz', email: 'r@x.ph', status: 'active', sites: [] }], sites: [], log: [] };
    },
    assignSite: async (op, sup, sys, pid) => { log.push(['assignSite', sup, sys, pid]); return {}; },
    unassignSite: async () => ({}), setDueTime: async () => ({}),
    emailSetup: async () => {
      log.push(['emailSetup']);
      if (opts.mailRefused) { const e = new Error('MAIN_OWNER_ONLY'); e.code = 'P0001'; throw e; }
      if (opts.mailError) throw new Error('Failed to fetch');
      return Object.assign({ to: ['boss@x.com'], saved: true, default_to: 'dacsapplication@gmail.com', last_sent_at: '2026-12-10T08:52:00Z',
        problem: null, waiting: 0, last_run_at: new Date().toISOString(), ready: true }, opts.mailSetup || {});
    },
    setEmailTo: async (list) => { log.push(['setEmailTo', list]); return { ok: true, to: list }; },
    pushSave: async () => ({}), pushRemove: async () => ({}), pushHas: async () => false
  };
  sb.SiteReportData = D;
  let cfg = null;
  const SVstub = {
    render: (host, c) => { cfg = c; log.push(['render', c.tab]); },
    panelHtml: (p) => JSON.stringify(p), section: (t, h) => h, lines: (l) => JSON.stringify(l), nextStep: (t, b) => t + b,
    error: (el, m) => { el.innerHTML = m; }, fill: (el, h) => { el.innerHTML = h; }, toast: (m) => log.push(['toast', m]),
    guardClose: (el, fn) => { el.svGuard = fn; }, closePop: () => log.push(['closePop'])
  };
  sb.SplitView = SVstub;
  vm.createContext(sb);
  vm.runInContext(read('js/site-report-core.js'), sb, { filename: 'site-report-core.js' });
  vm.runInContext(read('js/daily-reports-admin.js'), sb, { filename: 'daily-reports-admin.js' });
  if (opts.setup) opts.setup(sb);
  const host = { innerHTML: '', style: { display: 'block' }, handlers: {}, addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); } };
  const fire = async (type, dataset, extra) => {
    const t = Object.assign({
      dataset: dataset, value: '', closest(sel) { const a = sel === '[data-dr-act]' ? 'drAct' : sel === '[data-dr-f]' ? 'drF' : null; return a && this.dataset[a] != null ? this : null; }
    }, extra || {});
    await Promise.all((host.handlers[type] || []).map((f) => f({ target: t, key: t.key })));
    await fFlush();
  };
  return {
    sb, host, log, written, cfg: () => cfg, D,
    start: async () => { sb.initDailyReports(host); await fFlush(); },
    tap: (act, data) => fire('click', Object.assign({ drAct: act }, data || {})),
    fire: fire,
    type: (f, value) => fire('input', { drF: f }, { value: value }),
    pick: (f, value) => fire('change', { drF: f }, { value: value }),
    custom: (tab) => { cfg.onTab(tab); const el = { innerHTML: '' }; cfg.onCustom(el); return el; }
  };
}

atest('G1 tiles and groups from a sr_day fixture; late cards first with the red-edge class', async () => {
  const p = gPage(); await p.start();
  const c = p.cfg();
  eq(c.tiles.map((t) => [t.label, t.n]), [['Sent', 1], ['Late / not sent', 2], ['Needs waiting', 2], ['Sites with problems', 1], ['Workers tomorrow', 9]], 'tiles');
  eq(c.tabs.map((t) => t.label), ["Today's reports", 'Needs', 'History', 'Supervisors'], 'tabs');
  eq(c.groups.map((g) => g.title), ['Not sent yet', 'Sent', 'No work today'], 'groups');
  const first = c.groups[0].rows;
  eq(first.map((r) => r.title), ['De Leon Residence', 'Angeles Warehouse'], 'late first');
  eq([first[0].stripe, first[0].tint, first[1].stripe], ['red', true, undefined], 'red edge on the late card only');
  const sent = c.groups[1].rows[0];
  ok(sent.extra.includes('dr-bars'), 'planned vs done bar');
  ok(sent.sub.includes('1 done') && sent.sub.includes('1 ongoing') && sent.sub.includes('1 not yet'), 'plan sentence');
  ok(sent.chips.some((x) => x.text === 'Rain') && sent.chips.some((x) => x.text === '1 need waiting'), 'problem and need chips');
  ok(sent.meta.includes('Tomorrow: 9 workers') && sent.meta.includes('Ceiling boards'), 'crew tomorrow and plan');
  ok(/data-dr-act="yesterday"/.test(c.headHtml) && c.headHtml.includes('Print the day'), 'header buttons (the redesign draws Yesterday as a ‹ arrow)');
  eq(p.log.filter((x) => x[0] === 'day').map((x) => x[1]), [null], 'asked for today');
  await p.tap('yesterday');
  eq(p.log.filter((x) => x[0] === 'day').map((x) => x[1]), [null, '2026-12-04'], 'Yesterday steps one day back');
});

atest('G1b the day switcher: Next day is off on today, steps forward from an earlier day, and Today comes back', async () => {
  const p = gPage({ dayData: (d) => gDay({ day: d || '2026-12-05' }) }); await p.start();
  ok(/data-dr-act="nextday"[^>]*disabled/.test(p.cfg().headHtml), 'no Next day on today');
  ok(!/data-dr-act="today"/.test(p.cfg().headHtml), 'no Today button on today');
  await p.tap('nextday');
  eq(p.log.filter((x) => x[0] === 'day').map((x) => x[1]), [null], 'Next day on today asks nothing');
  await p.tap('yesterday');
  ok(/data-dr-act="today"/.test(p.cfg().headHtml) && !/data-dr-act="nextday"[^>]*disabled/.test(p.cfg().headHtml), 'Today and Next day offered on an earlier day');
  await p.tap('nextday');
  eq(p.log.filter((x) => x[0] === 'day').map((x) => x[1]), [null, '2026-12-04', null], 'Next day from yesterday asks for today');
});

atest('G2 Sunday fixture shows "No reports expected today" and no Late', async () => {
  const p = gPage({ dayData: () => gDay({ day: '2026-12-06', expected: false, tiles: { sent: 0, late_or_not_sent: 0, no_work: 0, needs_waiting: 0, sites_with_problems: 0, workers_tomorrow: 0 },
    sites: [gSite({ status: 'not_expected', report_id: null, kind: null, sent_at: null, report: undefined, problems: [], needs_waiting: 0 })] }) });
  await p.start();
  const c = p.cfg();
  ok(c.empty.includes('No reports expected today'), 'empty text');
  eq(c.groups, [], 'no cards');
  ok(!JSON.stringify(c).includes('Late') || !JSON.stringify(c.groups).includes('Late'), 'no Late card');
  ok(!/"stripe"/.test(JSON.stringify(c.groups)), 'no red edge');
});

atest('G3 Supervisors tab hidden when supervisorList rejects MAIN_OWNER_ONLY', async () => {
  const hidden = gPage({ supRefused: true }); await hidden.start();
  ok(!hidden.cfg().tabs.some((t) => t.id === 'supervisors'), 'hidden for a refusal');
  const shown = gPage(); await shown.start();
  ok(shown.cfg().tabs.some((t) => t.id === 'supervisors'), 'shown for the main owner');
  const el = shown.custom('supervisors');
  ok(el.innerHTML.includes('Ramon Cruz') && el.innerHTML.includes('Due time'), 'supervisor and due time drawn');
});

atest("G4 Needs columns; due_soon gets the red edge; Can't without reason does not call needCant", async () => {
  const board = { waiting: [gNeed({ due_soon: true }), gNeed({ id: 'n2', title: 'Gutter colour', due_soon: false })],
    handling: [gNeed({ id: 'n3', status: 'handling', handler: { name: 'Ana Reyes' }, title: 'Permit <b>x</b>' })], done_week: [gNeed({ id: 'n4', status: 'done', reply: 'Beige', title: 'Tile colour' })] };
  const p = gPage({ board }); await p.start();
  const el = p.custom('needs');
  const h = el.innerHTML;
  ok(h.includes('Waiting for someone') && h.includes('Being handled') && h.includes('Done this week'), 'three columns');
  eq((h.match(/dr-card late/g) || []).length, 1, 'red edge only on the due_soon need');
  ok(h.includes('I&#39;ll handle it'), 'take button');
  ok(h.includes('Permit &lt;b&gt;x&lt;/b&gt;') && !h.includes('<b>x'), 'title escaped');
  await p.tap('cant-open', { id: 'n3' });
  await p.tap('need-go');
  eq(p.log.filter((x) => x[0] === 'needCant').length, 0, "no reason, no call");
  ok(p.cfg() && el.innerHTML.includes('Give a reason.'), 'the reason error shows');
  await p.type('need.text', 'Waiting on the owner');
  await p.tap('need-go');
  const calls = p.log.filter((x) => x[0] === 'needCant');
  eq(calls.length, 1, 'one call with a reason');
  eq([calls[0][2], calls[0][3]], ['n3', 'Waiting on the owner']);
  await p.tap('take', { id: 'n1' });
  eq(p.log.filter((x) => x[0] === 'takeNeed').map((x) => x[2]), ['n1'], 'I\'ll handle it takes the need');
});

atest('G5 printDay calls day(day, true) and writes one block per site incl. "(site removed)"', async () => {
  const p = gPage(); await p.start();
  const r = await p.sb.DailyReportsAdmin.printDay('2026-12-05');
  eq(r, 'printed');
  ok(p.log.some((x) => x[0] === 'day' && x[1] === '2026-12-05' && x[2] === true), 'day(day, true)');
  const html = p.written.join('');
  eq((html.match(/<section class="site">/g) || []).length, 4, 'one block per site');
  ok(html.includes('(site removed)') && html.includes('De Leon Residence'), 'every site named');
  eq(p.log.filter((x) => x[0] === 'signedUrl').length, 0, 'no photos on these sites, none signed');
  const withPhotos = gPage({ dayData: () => gDay({ sites: [gSite({ report: { id: 'rep-a', kind: 'report', body: { work: [], photos: G_PHOTOS, problems: { tags: [], note: '' }, plan: [], crew: [] } } })] }) });
  await withPhotos.start();
  await withPhotos.sb.DailyReportsAdmin.printDay('2026-12-05');
  eq(withPhotos.log.filter((x) => x[0] === 'signedUrl').length, 6, 'at most 6 photos per site');
  const blocked = gPage({ noWindow: true }); await blocked.start();
  eq(await blocked.sb.DailyReportsAdmin.printDay('2026-12-05'), 'blocked', 'blocked pop-up is reported');
});

test('G6 daily-reports-admin.js prints no peso sign and calls no sbClient directly', () => {
  const src = read('js/daily-reports-admin.js');
  ok(!src.includes('₱'), 'no peso sign');
  ok(!/sbClient/.test(src), 'no sbClient');
  ok(!/\.rpc\(|\.from\(/.test(src), 'no direct rpc or table call');
  ok(/SiteReportData/.test(src), 'goes through SiteReportData');
  ok(/window\.DailyReportsAdmin|root\.DailyReportsAdmin/.test(src) && /root\.initDailyReports/.test(src), 'both entry points');
});

atest('G7 History site picker keeps only the chosen site card', async () => {
  const p = gPage(); await p.start();
  p.cfg().onTab('history'); await fFlush();
  eq(p.cfg().groups.reduce((n, g) => n + g.rows.length, 0), 4, 'all sites before picking');
  await p.pick('hist.site', 'site:pc:' + G_SITE_A);
  const rows = p.cfg().groups.reduce((a, g) => a.concat(g.rows), []);
  eq(rows.map((r) => r.title), ['Sample Residence'], 'only the chosen site');
  await p.pick('hist.site', '');
  eq(p.cfg().groups.reduce((n, g) => n + g.rows.length, 0), 4, 'all sites again');
});

atest('G8 a refusal hides the Supervisors tab; a generic error keeps it and shows the error', async () => {
  const good = { due_time: '17:00', supervisors: [{ id: F_U2, name: 'Ramon Cruz', email: 'r@x.ph', status: 'active', sites: [{ system: 'pc', project_id: G_SITE_A, name: 'Sample Residence' }] }], sites: [], log: [] };
  const generic = gPage({ supImpl: (n) => { if (n === 1) return good; throw new TypeError('Failed to fetch'); } });
  await generic.start();
  ok(generic.cfg().tabs.some((t) => t.id === 'supervisors'), 'tab after the first load');
  await generic.tap('sup-remove', { sys: 'pc', pid: G_SITE_A });
  ok(generic.cfg().tabs.some((t) => t.id === 'supervisors'), 'tab kept after a network error');
  ok(generic.cfg().notice.includes('reach the office'), 'error shown: ' + generic.cfg().notice);
  const refused = gPage({ supImpl: (n) => { if (n === 1) return good; const e = new Error('MAIN_OWNER_ONLY'); e.code = 'P0001'; throw e; } });
  await refused.start();
  await refused.tap('sup-remove', { sys: 'pc', pid: G_SITE_A });
  ok(!refused.cfg().tabs.some((t) => t.id === 'supervisors'), 'tab hidden by a refusal');
});

atest('G9 a site chosen on one day is cleared when the next day has no such site', async () => {
  const other = gSite({ system: 'pc', project_id: G_SITE_B, name: 'De Leon Residence', report_id: 'rep-z' });
  const p = gPage({ dayData: (d) => (d === '2026-12-03' ? gDay({ day: d, sites: [other] }) : gDay()) });
  await p.start();
  p.cfg().onTab('history'); await fFlush();
  await p.pick('hist.site', 'site:pc:' + G_SITE_A);
  eq(p.cfg().groups.reduce((a, g) => a.concat(g.rows), []).length, 1, 'one site chosen');
  await p.pick('hist.day', '2026-12-03'); await fFlush();
  const rows = p.cfg().groups.reduce((a, g) => a.concat(g.rows), []);
  eq(rows.map((r) => r.title), ['De Leon Residence'], "the new day's sites are all shown");
  ok(!/ selected>/.test(p.cfg().toolbar.replace('<option value="">All sites</option>', '')), 'select back on All sites');
});

atest('G10 a site with a different report id on another day stays selected', async () => {
  const p = gPage({ dayData: (d) => (d === '2026-12-03' ? gDay({ day: d, sites: [gSite({ report_id: 'rep-q' }), gSite({ system: 'pc', project_id: G_SITE_B, name: 'De Leon Residence', report_id: 'rep-z' })] }) : gDay()) });
  await p.start();
  p.cfg().onTab('history'); await fFlush();
  await p.pick('hist.site', 'site:pc:' + G_SITE_A);
  await p.pick('hist.day', '2026-12-03'); await fFlush();
  const rows = p.cfg().groups.reduce((a, g) => a.concat(g.rows), []);
  eq(rows.map((r) => r.title), ['Sample Residence'], 'only that site on the new day');
  ok(p.cfg().toolbar.includes('value="site:pc:' + G_SITE_A + '" selected'), 'still selected');
});

// ── H. User Navigator: the Supervisor role ──────────────────────────
console.log('\nH. User Navigator: Supervisor role');
const H_UN = read('js/user-navigator.js');
const H_HTML = read('admin.html');
const hSelect = (id) => { const i = H_HTML.indexOf('<select id="' + id + '"'); return i === -1 ? '' : H_HTML.slice(i, H_HTML.indexOf('</select>', i)); };
const hFn = (start, end) => { const a = H_UN.indexOf(start); const b = H_UN.indexOf(end, a); ok(a !== -1 && b !== -1, start + ' found'); return H_UN.slice(a, b); };

test('H1 role filter offers Supervisor and the labels say Supervisor', () => {
  ok(/<option value="supervisor">Supervisor<\/option>/.test(hSelect('unRoleFilter')), 'filter option');
  ok(/supervisor:\s*'Supervisor'/.test(H_UN), 'role label');
  ok(!/value="supervisor"/.test(hSelect('emp-create-role')), 'create option is not hard-coded');
});

test('H2 the create option is added in JS only for the owner role', () => {
  const m = hFn('window.unOpenAddEmployeeModal = function', 'window.unCloseAddEmployeeModal');
  const gate = m.indexOf("currentUserRole === 'owner'");
  ok(gate !== -1, 'owner gate');
  const add = m.search(/value\s*=\s*'supervisor'/);
  ok(add > gate, 'option added after the gate');
  ok(/\.remove\(\)/.test(m), 'option removed when not owner');
});

test('H3 the hint text is verbatim and shown only while Supervisor is picked', () => {
  const hint = "Use the supervisor's own email address so 'Forgot password' works. Assign their sites in Daily Reports › Supervisors.";
  ok(H_UN.includes(hint) || H_UN.includes(hint.replace(/'/g, "\'")), 'hint text');
  ok(/=== 'supervisor'/.test(hFn('window.unOpenAddEmployeeModal = function', 'window.unCloseAddEmployeeModal')), 'toggle by picked value');
});

test('H4 edit role is disabled and noted for a supervisor row, never offered otherwise', () => {
  const m = hFn('window.unOpenEditModal = function', 'window.unCloseEditModal');
  ok(/user\.role === 'supervisor'/.test(m), 'supervisor case');
  ok(m.includes("A Supervisor account's role can't be changed.") || m.includes("A Supervisor account\'s role can\'t be changed."), 'note text');
  ok(/if \(isSup\) roleEl\.disabled = true;/.test(m), 'disabled for supervisor');
  ok(/option\[value="supervisor"\]/.test(m) && /\.remove\(\)/.test(m), 'option removed for other rows');
  ok(!/value="supervisor"/.test(hSelect('un-edit-role')), 'edit select not hard-coded');
});

test('H5 the status toggle on supervisor rows is owner-only, with the refusal message', () => {
  const row = hFn('function _buildRow', 'return `<tr');
  ok(/user\.role === 'supervisor' && window\.currentUserRole !== 'owner'/.test(row), 'toggle hidden unless owner');
  const tg = hFn('window.unToggleStatus = ', 'window.unViewProfile');
  ok(/MAIN_OWNER_ONLY/.test(tg), 'refusal code');
  ok(tg.includes("alert('Only the main owner can do this.')"), 'exact alert');
});

test('H7 the profile modal button is gated the same way for supervisor rows', () => {
  const pr = hFn('window.unViewProfile = ', 'window.unCloseProfile');
  const g = pr.indexOf("user.role === 'supervisor' && window.currentUserRole !== 'owner'");
  ok(g !== -1, 'gate present in unViewProfile');
  ok(g < pr.indexOf('unToggleStatus('), 'gate comes before the toggle button');
});

test('H6 _ojtRoles is unchanged and Buyer/OJT never reach supervisor rows', () => {
  ok(H_UN.includes("const _ojtRoles      = ['worker', 'teamLeader', 'staff'];"), '_ojtRoles exact');
  ok(/user\.role === 'staff' \? _buyers/.test(H_UN), 'buyer staff-only');
});

// ── Final fix wave: N1, I1-I4, M5, M8, M9, M11 ─────────────────────
console.log('\nFinal fixes');
test('N1 ten primary tabs: the three media blocks and the width:0 rule, and admin.html links the css with ?v=', () => {
  const css = read('css/admin-renovation.css');
  const i = css.indexOf('/* Ten primary tabs');
  ok(i !== -1, 'comment present');
  const t = css.slice(i);
  ok(/@media \(min-width: 901px\) \{\s*\.portal-topnav > \.portal-primary-tabs \{ width: 0; \}/.test(t), 'width 0 block');
  ok(/@media \(min-width: 901px\) and \(max-width: 1919\.98px\) \{[^@]*gap: 20px;[^@]*padding: 9px 12px;/.test(t), '1919.98 tier');
  ok(/@media \(min-width: 1500px\) and \(max-width: 1679\.98px\) \{[^@]*font-size: 13px;/.test(t), '1500-1679.98 compact one-row tier');
  ok(/@media \(min-width: 901px\) and \(max-width: 1499\.98px\) \{[^@]*flex-wrap: wrap;[^@]*flex: 1 0 100%;[^@]*padding: 6px 0;[^@]*border-top/.test(t), '1499.98 wrap tier with symmetric padding');
  ok(i > css.indexOf('/* Responsive'), 'after the small-screens block');
  ok(read('admin.html').includes('href="css/admin-renovation.css?v=20261207c"'), 'cache-bust v=20261207c on the link');
});
atest('I2 a not_expected (Sunday) card offers Start a report and no No work today link', async () => {
  const p = fPhone({ home: fHomeData({ expected: false, sites: [{ system: 'pc', project_id: F_SITE_A, name: 'Sample Residence', status: 'not_expected', report_id: null }] }) });
  await p.start();
  const html = p.host.innerHTML;
  ok(html.includes('Start a report') && html.includes('data-act="open"'), 'start action');
  ok(!html.includes('No work today'), 'no No work today link');
  await p.tap('open', { site: '0' });
  eq(p.log.filter((c) => c[0] === 'start').length, 1, 'the report page starts');
});
atest('I3 the need form uploads the optional photo and sends its path (home and report page)', async () => {
  const p = fPhone(); await p.start();
  await p.tap('ask');
  await p.type('nf.title', 'Sand');
  await p.files('nf-photo');
  await p.tap('ask-send');
  const up = p.log.filter((c) => c[0] === 'uploadPhoto'), rn = p.log.filter((c) => c[0] === 'raiseNeed');
  eq(up.length, 1, 'one upload'); eq([up[0][1], up[0][2], up[0][3]], [F_U1, 'pc', F_SITE_A], 'same folder rules as report photos');
  eq(rn[0][4].photo, F_PHOTO, 'the uploaded path is sent');
  const q = fPhone(); await q.start();
  await q.tap('ask'); await q.type('nf.title', 'Cement');
  await q.tap('ask-send');
  eq(q.log.filter((c) => c[0] === 'raiseNeed')[0][4].photo, null, 'no photo, null');
  const r = fPhone(); await r.start();
  await fFillGood(r);
  await r.tap('need-form'); await r.type('nf.title', 'Pullout permit');
  await r.files('nf-photo');
  await r.tap('need-add'); await r.tap('send');
  eq(r.log.filter((c) => c[0] === 'raiseNeed')[0][4].photo, F_PHOTO, 'a report-page need carries it too');
});
atest('I4 a send retried after an edit uses a NEW op; an unedited retry reuses the SAME op', async () => {
  const p = fPhone({ sendFails: [new TypeError('Failed to fetch'), new TypeError('Failed to fetch'), null] }); await p.start();
  await fFillGood(p);
  await p.tap('send');
  await p.tap('send');
  let s = p.log.filter((c) => c[0] === 'send');
  eq(s[1][1], s[0][1], 'unedited retry: same op');
  await p.type('work.0.text', 'Wall tiling - CR 1 (edited after the lost answer)');
  await p.tap('send');
  s = p.log.filter((c) => c[0] === 'send');
  ok(s[2][1] !== s[1][1], 'edited body: a new op');
  eq(s[2][4].work[0].text, 'Wall tiling - CR 1 (edited after the lost answer)', 'the edit is in the body');
});
atest('M8 a supervisor with no site sees "No site assigned to you yet."', async () => {
  const p = fPhone({ home: fHomeData({ sites: [] }) }); await p.start();
  ok(p.host.innerHTML.includes('No site assigned to you yet.'), 'plain line');
  ok(!p.host.innerHTML.includes('no longer assigned'), 'not the removed-site error');
});
test('M5 admin.js toggles sr-mode on every sign-in and removes it on the login screen', () => {
  const js = read('js/admin.js');
  const dash = js.slice(js.indexOf('function showDashboard()'), js.indexOf('function showDashboard()') + 1500);
  ok(dash.indexOf("classList.toggle('sr-mode', currentUserRole === 'supervisor')") !== -1, 'toggle');
  ok(dash.indexOf("classList.toggle('sr-mode'") < dash.indexOf("if (currentUserRole === 'supervisor') return;"), 'toggle comes before the early return');
  const login = js.slice(js.indexOf('function showLogin()'), js.indexOf('function showLogin()') + 400);
  ok(login.includes("classList.remove('sr-mode')"), 'removed in showLogin');
});
test('M11 both push turn-on paths ask for permission before any await', () => {
  ['js/site-report-phone.js', 'js/daily-reports-admin.js'].forEach((f) => {
    const src = read(f), i = src.indexOf('async function togglePush(');
    const body = src.slice(i, src.indexOf('\n    }\n', i));
    const ask = body.indexOf('Notification.requestPermission()'), first = body.indexOf('await ');
    ok(ask !== -1 && first !== -1 && ask < first, f + ': requestPermission is called before the first await');
    ok(body.indexOf('await asked') > body.indexOf('_pmSwReg()'), f + ': the answer is awaited afterwards');
  });
});
atest('I3 office: a need with photo_path shows a Photo action that signs on open; one without does not', async () => {
  const PH = 'siteReports/' + F_U1 + '/pc/' + G_SITE_A + '/dddddddd-dddd-4ddd-8ddd-dddddddddddd.jpg';
  const board = { waiting: [gNeed({ photo_path: PH }), gNeed({ id: 'n2', title: 'No photo here' })], handling: [gNeed({ id: 'n3', status: 'handling', handler: { name: 'Ana' } })], done_week: [] };
  const p = gPage({ board }); await p.start();
  const el = p.custom('needs');
  eq((el.innerHTML.match(/data-dr-act="need-photo"/g) || []).length, 1, 'one Photo action, only for the need with a photo');
  ok(el.innerHTML.includes('data-path="' + PH + '"'), 'carries the path');
  eq(p.log.filter((x) => x[0] === 'signedUrl').length, 0, 'nothing signed on the list');
  await p.tap('need-photo', { path: PH });
  eq(p.log.filter((x) => x[0] === 'signedUrl').map((x) => x[1]), [PH], 'signed on open');
});
atest('M9 the Done / Can\'t box allows 300 characters (the server limit); the reply box stays 500', async () => {
  const board = { waiting: [], handling: [gNeed({ id: 'n3', status: 'handling', handler: { name: 'Ana' } })], done_week: [] };
  const p = gPage({ board }); await p.start();
  const el = p.custom('needs');
  await p.tap('done-open', { id: 'n3' });
  ok(/data-dr-f="need\.text" maxlength="300"/.test(el.innerHTML), 'need text maxlength 300');
  ok(/maxlength="500" data-dr-reply/.test(read('js/daily-reports-admin.js')), 'reply textarea stays 500');
});

// ── L. Supervisor sheet layout (owner, 8 Dec 2026) ──────────────────
// The Ask form's photo button reused the 60px "+" tile (.sr-add, 26px type),
// so "+ Add a photo" overflowed it; and the sheet spanned the whole window on
// a wide screen while the page is 640px.
console.log('\nL. Supervisor sheet layout');
const L_CSS = read('css/site-report.css');
const lRule = (sel) => { const i = L_CSS.indexOf(sel + ' {'); ok(i !== -1, 'no rule for ' + sel); return L_CSS.slice(i, L_CSS.indexOf('}', i)); };
test('L1 the Ask form photo button is a full-width row in body type, not the 60px tile', () => {
  const r = lRule('.sr-add.sr-nfphoto');
  ok(/width:\s*100%/.test(r) && /height:\s*auto/.test(r), 'full width, natural height');
  ok(/font-size:\s*14px/.test(r), 'body type size');
  ok(/text-overflow:\s*ellipsis/.test(r) && /white-space:\s*nowrap/.test(r), 'a long file name is cut, not wrapped');
  ok(L_CSS.indexOf('.sr-add.sr-nfphoto {') > L_CSS.indexOf('.sr-add {'), 'comes after .sr-add so it wins');
});
test('L2 the sheet is no wider than the 640px supervisor page and centred', () => {
  const r = lRule('.sr-sheet');
  ok(/max-width:\s*640px/.test(r), 'max-width 640px');
  ok(/margin:\s*0 auto/.test(r), 'centred');
  ok(/box-sizing:\s*border-box/.test(r), 'padding inside the 640px');
});
test('L3 admin.html loads the new site-report.css (cache-bust moved on)', () => {
  const v = (/css\/site-report\.css\?v=(\d{8}[a-z])/.exec(read('admin.html')) || [])[1] || '';
  ok(v > '20261208a', 'version after the sheet fix (' + v + ')');
});

// ── T. Employment Terms box: the PDF link must unlock the checkbox ──
// A stored Terms PDF is a public-style uploads URL. supabase-config.js catches
// every click on such a link in the capture phase and stops it (it opens a
// signed copy instead), so the link's own onclick — the read-gate unlock —
// never ran: supervisors (and staff) could not tick the box (owner, 8 Dec 2026).
console.log('\nT. Employment Terms box (PDF link)');
const T_CFG = read('js/supabase-config.js');
const T_RE = new RegExp(T_CFG.match(/const DACS_PUB_UPLOADS_RE = \/(.+)\/;/)[1]);
const T_PUB = 'https://x.supabase.co/storage/v1/object/public/uploads/employeeTermsGlobal/1_TERMS.pdf';
const T_SIGNED = 'https://x.supabase.co/storage/v1/object/sign/uploads/employeeTermsGlobal/1_TERMS.pdf?token=t';
function tGate(pdfUrl, signImpl) {
  const vm = require('vm');
  const js = read('js/admin.js');
  const slice = (from, to) => { const i = js.indexOf(from); const j = js.indexOf(to, i); ok(i !== -1 && j !== -1, 'SLICE NOT FOUND: ' + from); return js.slice(i, j); };
  const src = slice('async function _showEmployeeAgreementGate(user)', '\n// Simple HTML-attribute escaper')
    + slice('function _empEsc(s)', '\n') + '\nlet _empReadGateLocked = false;\n';
  const els = {}, signCalls = [];
  const el = (id) => (els[id] = els[id] || { id, style: {}, dataset: {}, innerHTML: '', textContent: '', value: '' });
  const sb = {
    console, signCalls,
    document: {
      getElementById: (id) => (id === 'emp-agreement-modal' && !els[id]) ? null : el(id),
      createElement: () => el('emp-agreement-modal'),
      body: { appendChild() {} },
    },
    setTimeout: () => 0,
    _empInitAgreementPad() {}, empToggleAgreementBtn() {},
    _empAgreementProfile: async () => ({ firstName: 'Test', lastName: 'Supervisor' }),
    _empLoadGlobalTerms: async () => ({ text: 'x', pdfUrl, pdfName: 't.pdf' }),
  };
  sb.window = sb;
  sb.dacsSignedUrl = async (u, exp) => { signCalls.push([u, exp]); return signImpl(u); };
  vm.createContext(sb);
  vm.runInContext(src + '\nthis.__gate = _showEmployeeAgreementGate;', sb, { filename: 'admin.js (gate)' });
  return sb.__gate({ uid: 'u1' }).then(() => {
    const html = el('emp-agreement-text').innerHTML;
    const m = html.match(/<a href="([^"]*)"[^>]*id="emp-agreement-openpdf"[^>]*onclick="empMarkPdfOpened\(\)"/);
    return { href: m ? m[1].replace(/&amp;/g, '&') : null, signCalls };
  });
}
test('T1 the page-wide interceptor catches a public uploads link but not a signed one', () => {
  ok(T_RE.test(T_PUB), 'public uploads URL is intercepted');
  ok(!T_RE.test(T_SIGNED), 'signed URL is left alone, so the link\'s onclick runs');
  ok(/ev\.stopPropagation\(\);/.test(T_CFG) && /document\.addEventListener\('click', function \(ev\)/.test(T_CFG), 'the interceptor stops the click');
});
atest('T2 a stored public Terms PDF is signed before the link is drawn, so the click reaches the unlock', async () => {
  const r = await tGate(T_PUB, () => T_SIGNED);
  ok(r.href, 'the Open Terms link (with its unlock onclick) is drawn');
  eq(r.href, T_SIGNED, 'href is the signed copy');
  ok(!T_RE.test(r.href), 'the interceptor will not catch it');
  eq(r.signCalls.length, 1, 'signed once');
  ok(r.signCalls[0][1] >= 8 * 3600, 'the link stays valid for hours, not the 1-hour default (a box left open still opens)');
});
atest('T3 if signing fails the box still opens, with the stored link', async () => {
  const r = await tGate(T_PUB, () => { throw new Error('denied'); });
  eq(r.href, T_PUB, 'falls back to the stored link');
});
atest('T4 a Terms PDF that is not one of our uploads is drawn as-is and never signed', async () => {
  const ext = 'https://example.com/terms.pdf';
  const r = await tGate(ext, () => { throw new Error('must not sign'); });
  eq(r.href, ext);
  eq(r.signCalls.length, 0, 'no signing');
});

// ── P. Problems today: the materials box and the permit box (owner, 8 Dec 2026) ──
console.log('\nP. Problems today boxes');
atest('P1 the phone shows None, No materials, Waiting for permit, Other: no Rain, no Client change', async () => {
  const p = fPhone(); await p.start();
  await p.tap('open', { site: '0' });
  const chips = [...p.host.innerHTML.matchAll(/data-act="ptag"[^>]*data-v="([a-z_]+)"/g)].map((m) => m[1]);
  eq(chips, ['none', 'no_materials', 'waiting_permit', 'other']);
  ok(!p.host.innerHTML.includes('data-f="problems.materials"') && !p.host.innerHTML.includes('data-f="problems.permit"'), 'no box until its button is on');
});
atest('P2 No materials opens a required "Materials needed" box; its text is sent', async () => {
  const p = fPhone(); await p.start();
  await fFillGood(p);
  await p.tap('ptag', { v: 'no_materials' });
  const html = p.host.innerHTML;
  ok(/data-f="problems\.materials"[^>]*maxlength="300"/.test(html), 'materials box, 300 characters');
  ok(html.includes('Materials needed'), 'labelled');
  ok(!html.includes('data-f="problems.permit"'), 'no permit box');
  await p.tap('send');
  eq(p.log.filter((c) => c[0] === 'send').length, 0, 'not sent with the box empty');
  ok(p.host.innerHTML.includes('Write the materials needed.'), 'the message shows');
  await p.type('problems.materials', '20 bags cement, 3 cu.m sand');
  await p.tap('send');
  const s = p.log.filter((c) => c[0] === 'send');
  eq(s.length, 1, 'sent');
  eq(s[0][4].problems, { tags: ['no_materials'], note: '', materials: '20 bags cement, 3 cu.m sand', permit: '' });
});
atest('P3 Waiting for permit opens a required "Permit needed" box; turning it off drops the text', async () => {
  const p = fPhone(); await p.start();
  await fFillGood(p);
  await p.tap('ptag', { v: 'waiting_permit' });
  ok(/data-f="problems\.permit"[^>]*maxlength="300"/.test(p.host.innerHTML), 'permit box, 300 characters');
  ok(p.host.innerHTML.includes('Permit needed'), 'labelled');
  await p.tap('send');
  ok(p.host.innerHTML.includes('Write the permit needed.'), 'the message shows');
  await p.type('problems.permit', 'Barangay permit for hauling');
  await p.tap('ptag', { v: 'waiting_permit' });
  ok(!p.host.innerHTML.includes('data-f="problems.permit"'), 'box gone with its button');
  await p.tap('ptag', { v: 'none' });
  await p.tap('send');
  const s = p.log.filter((c) => c[0] === 'send');
  eq(s.length, 1);
  eq(s[0][4].problems, { tags: ['none'], note: '', materials: '', permit: '' }, 'text of a button turned off is not sent');
});
atest('P4 a report read back on the phone shows what was typed in the boxes; an old one still reads Rain', async () => {
  const p = fPhone({ reportBody: { kind: 'report', work: [], photos: [], workers: {},
    problems: { tags: ['no_materials', 'waiting_permit'], note: '', materials: 'Tile adhesive', permit: 'Delivery pass' } } });
  await p.start();
  await p.tap('hist-open', { id: 'r1' });
  ok(p.host.innerHTML.includes('No materials: Tile adhesive · Waiting for permit: Delivery pass'), 'one line with both boxes');
  const q = fPhone({ reportBody: { kind: 'report', work: [], photos: [], workers: {}, problems: { tags: ['rain'], note: 'Heavy' } } });
  await q.start();
  await q.tap('hist-open', { id: 'r1' });
  ok(q.host.innerHTML.includes('Rain · Heavy'), 'old report keeps its words');
  const n = fPhone({ reportBody: { kind: 'report', work: [], photos: [], workers: {}, problems: { tags: ['none'], note: '' } } });
  await n.start();
  await n.tap('hist-open', { id: 'r1' });
  ok(/Problems today<\/div><div class="sr-card">None</.test(n.host.innerHTML), 'None when there were no problems');
});
atest('P5 office panel and print show the boxes; an old report still reads Rain', async () => {
  const body = { work: [], photos: [], plan: [], crew: [], workers: {},
    problems: { tags: ['no_materials', 'waiting_permit'], note: '', materials: '20 bags cement', permit: 'Barangay permit' } };
  const p = gPage({ reportBody: body }); await p.start();
  const panel = { dataset: { svId: 'rep-a' }, innerHTML: '' };
  p.cfg().onSelect('rep-a', panel); await fFlush();
  ok(panel.innerHTML.includes('No materials: 20 bags cement · Waiting for permit: Barangay permit'), 'office panel');
  const q = gPage({ dayData: () => gDay({ sites: [gSite({ report: { id: 'rep-a', kind: 'report', body: body } })] }) }); await q.start();
  await q.sb.DailyReportsAdmin.printDay('2026-12-05');
  ok(q.written.join('').includes('No materials: 20 bags cement · Waiting for permit: Barangay permit'), 'print');
  const old = gPage({ reportBody: { work: [], photos: [], plan: [], crew: [], workers: {}, problems: { tags: ['rain', 'client_change'], note: '' } } }); await old.start();
  const op = { dataset: { svId: 'rep-a' }, innerHTML: '' };
  old.cfg().onSelect('rep-a', op); await fFlush();
  ok(op.innerHTML.includes('Rain · Client change'), 'old report keeps its words');
});

// ── K. Report email setup (0132) ────────────────────────────────────
console.log('\nK. Report email setup (0132)');
test('K1 emailOk: the same rule as the server', () => {
  for (const e of ['a@x.ph', 'first.last+tag@sub.domain.com']) eq(SRC.emailOk(e), true, e);
  for (const e of ['nope', 'a@b', 'a b@c.com', 'a@b.co\nx', 'x'.repeat(250) + '@a.com', '', null, 'A@x.ph']) eq(SRC.emailOk(e), false, String(e));
  eq([SRC.EMAIL_MAX, SRC.EMAIL_DEFAULT], [5, 'dacsapplication@gmail.com']);
});
test('K2 splitEmails / addEmails: paste several, trims, lower-cases, drops repeats; stops at a bad one; five at most', () => {
  eq(SRC.splitEmails(' A@x.com, boss@x.com;\n b@y.ph  '), ['a@x.com', 'boss@x.com', 'b@y.ph']);
  eq(SRC.splitEmails(''), []);
  eq(SRC.addEmails(['boss@x.com'], ' A@x.com, boss@x.com; b@y.ph '), { list: ['boss@x.com', 'a@x.com', 'b@y.ph'], bad: null, tooMany: false });
  eq(SRC.addEmails([], 'ok@x.ph bad'), { list: [], bad: 'bad', tooMany: false }, 'a bad one leaves the list as it was');
  eq(SRC.addEmails(['a@x.ph', 'b@x.ph', 'c@x.ph', 'd@x.ph', 'e@x.ph'], 'f@x.ph').tooMany, true);
  eq(SRC.addEmails(['a@x.ph', 'b@x.ph', 'c@x.ph', 'd@x.ph', 'e@x.ph'], 'f@x.ph').list.length, 5);
  eq(SRC.addEmails(['a@x.ph', 'b@x.ph', 'c@x.ph', 'd@x.ph', 'e@x.ph'], 'A@x.ph').tooMany, false, 'a repeat is not a sixth');
});
test('K3 mailStatus: one line, first that applies', () => {
  const now = '2026-12-10T09:00:00Z';
  const base = { to: ['boss@x.com'], last_sent_at: '2026-12-10T08:52:00Z', problem: null, waiting: 0, last_run_at: '2026-12-10T08:59:00Z', ready: true };
  const st = (o) => SRC.mailStatus(Object.assign({}, base, o), now);
  eq(st({ ready: null, last_run_at: null }), 'Gmail not set up yet');
  eq(st({ ready: false }), 'Gmail not set up yet');
  eq(st({ to: [] }), 'Paused: no addresses');
  eq(st({ problem: 'Gmail refused the app password', waiting: 2 }), 'Problem: Gmail refused the app password · will try again');
  eq(st({ problem: 'old trouble', waiting: 0 }), 'Last sent: Thu 10 Dec, 4:52 PM', 'a problem with nothing waiting is not shown');
  eq(st({ last_run_at: '2026-12-10T08:29:00Z' }), 'Problem: the email timer last ran Thu 10 Dec, 4:29 PM');
  eq(st({ last_run_at: '2026-12-10T08:31:00Z' }), 'Last sent: Thu 10 Dec, 4:52 PM', '29 minutes is fine');
  eq(st({ last_sent_at: null }), 'Not sent yet');
  eq(SRC.mailStatus(null, now), 'Gmail not set up yet');
});
atest('G11 the Supervisors tab shows the email card: list, add box, Save and the status line', async () => {
  const p = gPage({ mailSetup: { to: ['boss@x.com', '<b>@x.ph'] } }); await p.start();
  const h = p.custom('supervisors').innerHTML;
  ok(h.includes('Email copy of every report'), 'title');
  ok(h.includes('Each address gets the full report, photos included. No addresses = no emails.'), 'note');
  ok(h.includes('boss@x.com') && h.includes('&lt;b&gt;@x.ph') && !h.includes('<b>@x.ph'), 'addresses, escaped');
  eq((h.match(/data-dr-act="mail-remove"/g) || []).length, 2, 'a remove button per address');
  ok(/data-dr-f="mail\.add"/.test(h) && /data-dr-act="mail-add"/.test(h) && /data-dr-act="mail-save"/.test(h), 'add box, Add, Save');
  ok(/<input type="text" inputmode="email"[^>]*data-dr-f="mail\.add"/.test(h), 'a text box with the email keyboard (type="email" would strip the line breaks of a pasted column)');
  ok(h.includes('Last sent: Thu 10 Dec, 4:52 PM'), 'status line');
  ok(h.includes('Due time'), 'the due-time card is still there');
});
atest('G12 Add checks the address first; a good one is drawn; the x removes it', async () => {
  const p = gPage(); await p.start();
  const el = p.custom('supervisors');
  await p.type('mail.add', 'bad');
  await p.tap('mail-add');
  ok(el.innerHTML.includes('Check this email address: bad'), 'names the bad address');
  eq(p.log.filter((x) => x[0] === 'setEmailTo').length, 0, 'nothing saved');
  await p.type('mail.add', 'New@X.ph');
  await p.tap('mail-add');
  ok(el.innerHTML.includes('new@x.ph') && !el.innerHTML.includes('Check this email address'), 'drawn, message cleared');
  await p.tap('mail-remove', { i: '0' });
  ok(!el.innerHTML.includes('boss@x.com') && el.innerHTML.includes('new@x.ph'), 'the first one removed');
  eq(p.log.filter((x) => x[0] === 'setEmailTo').length, 0, 'still nothing saved until Save');
  await p.fire('keydown', { drF: 'mail.add' }, { key: 'Enter', value: 'third@x.ph' });
  ok(el.innerHTML.includes('third@x.ph'), 'Enter acts like Add');
});
atest('G13 Save keeps a typed address that was not added; an empty list asks first', async () => {
  const p = gPage(); await p.start();
  p.custom('supervisors');
  await p.type('mail.add', 'new@x.ph');
  await p.tap('mail-save');
  eq(p.log.filter((x) => x[0] === 'setEmailTo').map((x) => x[1]), [['boss@x.com', 'new@x.ph']], 'typed address saved too');
  ok(p.log.some((x) => x[0] === 'toast' && x[1] === 'Email list saved.'), 'saved toast');
  const no = gPage({ confirm: false }); await no.start();
  no.custom('supervisors');
  await no.tap('mail-remove', { i: '0' });
  await no.tap('mail-save');
  ok(no.log.some((x) => x[0] === 'confirm' && x[1] === 'Stop emailing reports? Reports sent while the list is empty are not emailed later.'), 'asked');
  eq(no.log.filter((x) => x[0] === 'setEmailTo').length, 0, 'cancel saves nothing');
  const yes = gPage(); await yes.start();
  yes.custom('supervisors');
  await yes.tap('mail-remove', { i: '0' });
  await yes.tap('mail-save');
  eq(yes.log.filter((x) => x[0] === 'setEmailTo').map((x) => x[1]), [[]], 'OK saves the empty list');
  const bad = gPage(); await bad.start();
  const el = bad.custom('supervisors');
  await bad.type('mail.add', 'oops');
  await bad.tap('mail-save');
  ok(el.innerHTML.includes('Check this email address: oops'), 'a bad typed address stops Save');
  eq(bad.log.filter((x) => x[0] === 'setEmailTo').length, 0);
});
atest('G14 the email setup failing to load keeps the Supervisors tab; the error shows in the email card only', async () => {
  const p = gPage({ mailError: true }); await p.start();
  ok(p.cfg().tabs.some((t) => t.id === 'supervisors'), 'tab kept');
  const h = p.custom('supervisors').innerHTML;
  ok(h.includes('Due time') && h.includes('Ramon Cruz'), 'the rest of the tab');
  ok(h.includes('Email copy of every report') && h.includes('Couldn&#39;t reach the office'), 'error inside the card');
  ok(!/data-dr-act="mail-save"/.test(h), 'no Save without a loaded list');
});

// 0133: Project Management projects can have a supervisor too, so the two site pickers group by system.
const G_PM_3 = '33333333-3333-4333-8333-333333333333';
const groupOf = (html, label) => { const m = html.match(new RegExp('<optgroup label="' + label + '">([\\s\\S]*?)</optgroup>')); return m ? m[1] : null; };
atest('G15 Assign a site groups Project Control and Project Management; a name in both shows once in each', async () => {
  const p = gPage({ supImpl: () => ({ due_time: '17:00', log: [],
    supervisors: [{ id: F_U2, name: 'Ramon Cruz', email: 'r@x.ph', status: 'active', sites: [] }],
    sites: [{ system: 'pc', project_id: G_SITE_A, name: 'Christmas Tree Installation' },
      { system: 'pm', project_id: G_SITE_B, name: 'Christmas Tree Installation' },
      { system: 'pm', project_id: G_PM_3, name: 'Los Churreros <Baliuag>' }] }) });
  await p.start();
  const h = p.custom('supervisors').innerHTML;
  const pc = groupOf(h, 'Project Control'), pm = groupOf(h, 'Project Management');
  ok(pc != null && pm != null, 'both groups drawn');
  ok(h.indexOf('<optgroup label="Project Control">') < h.indexOf('<optgroup label="Project Management">'), 'Project Control first');
  ok(pc.includes('value="pc:' + G_SITE_A + '"') && !pc.includes('value="pm:'), 'Project Control holds the pc site only');
  ok(pm.includes('value="pm:' + G_SITE_B + '"') && pm.includes('value="pm:' + G_PM_3 + '"') && !pm.includes('value="pc:'), 'Project Management holds both pm sites');
  // Counted in the card's picker: the sites have no supervisor, so the redesign also lists them above the cards.
  const pickerHtml = (h.match(/<select class="sv-select" data-dr-f="assign"[\s\S]*?<\/select>/) || [''])[0];
  eq((pickerHtml.match(/Christmas Tree Installation/g) || []).length, 2, 'the shared name once in each group');
  ok(pm.includes('Los Churreros &lt;Baliuag&gt;') && !h.includes('<Baliuag>'), 'names escaped');
  await p.pick('assign', 'pm:' + G_PM_3);
});
atest('G16 History site filter groups by system; no empty group; the chosen site stays selected', async () => {
  const p = gPage(); await p.start();
  p.cfg().onTab('history'); await fFlush();
  const t1 = p.cfg().toolbar;
  ok(t1.includes('<option value="">All sites</option>'), 'All sites stays first, outside the groups');
  ok(groupOf(t1, 'Project Control').includes('value="site:pc:' + G_SITE_A + '"'), 'a pc site under Project Control');
  ok(groupOf(t1, 'Project Management').includes('value="site:pm:' + G_SITE_C + '"'), 'a pm site under Project Management');
  const pcOnly = gPage({ dayData: (d) => gDay({ day: d, sites: [gSite(), gSite({ project_id: G_SITE_B, name: 'De Leon Residence', report_id: 'rep-b' })] }) });
  await pcOnly.start();
  pcOnly.cfg().onTab('history'); await fFlush();
  await pcOnly.pick('hist.site', 'site:pc:' + G_SITE_A);
  const t2 = pcOnly.cfg().toolbar;
  ok(t2.includes('<optgroup label="Project Control">') && !t2.includes('Project Management'), 'no empty Project Management group');
  ok(new RegExp('value="site:pc:' + G_SITE_A + '" selected>').test(t2), 'the chosen site stays selected');
});

// Supervisors tab redesign (owner, 9 Dec 2026): coverage tiles, the sites with no supervisor,
// the cards, and the Move box in place of the browser's pop-up.
const G_SUP2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', G_SUP3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function gSupList() {
  return { due_time: '17:30', log: [{ at: '2026-12-09T02:42:00Z', action: 'site_assigned', user_name: 'Ana <Reyes>', site_name: 'Sample Residence', by_name: 'Main owner' }],
    supervisors: [
      { id: F_U2, name: 'Ramon Cruz', email: 'r@x.ph', status: 'active', sites: [{ system: 'pc', project_id: G_SITE_A, name: 'Sample Residence', assigned_at: '2026-12-01T17:00:00Z' }] },
      { id: G_SUP2, name: 'Ana Reyes', email: 'a@x.ph', status: 'active', sites: [] },
      { id: G_SUP3, name: 'Carlo Santos', email: 'c@x.ph', status: 'inactive', sites: [] }],
    sites: [{ system: 'pc', project_id: G_SITE_A, name: 'Sample Residence', supervisor_id: F_U2 },
      { system: 'pm', project_id: G_SITE_B, name: 'Office <Fit-out>', supervisor_id: null }] };
}
atest('G18 Supervisors tab: coverage tiles, the no-supervisor list, and the day tiles step aside', async () => {
  const p = gPage({ supImpl: gSupList }); await p.start();
  const h = p.custom('supervisors').innerHTML;
  eq(p.cfg().tiles, [], 'no day tiles on the Supervisors tab');
  ok(!/data-dr-act="yesterday"/.test(p.cfg().headHtml), 'no day switcher on the Supervisors tab');
  ok(/dr-sum-n">3</.test(h) && h.includes('2 active · 1 switched off'), 'supervisor count');
  ok(/dr-sum-n">1 <span>of 2<\/span>/.test(h) && h.includes('width:50%'), 'sites with a supervisor, and the bar');
  ok(h.includes('1 site has no supervisor') && h.includes('No report expected from these sites'), 'the gap is named');
  ok(h.includes('Office &lt;Fit-out&gt;') && !h.includes('<Fit-out>') && h.includes('Project Management'), 'the site, escaped, with its system');
  const pick = (h.match(/data-dr-f="uassign"[\s\S]*?<\/select>/) || [''])[0];
  ok(pick.includes('Ramon Cruz') && pick.includes('Ana Reyes') && !pick.includes('Carlo Santos'), 'only active supervisors are offered');
  ok(h.includes('5:30 PM') && h.includes('Due time'), 'the due time');
  ok(h.includes('Since 2 Dec') && h.includes('>PC<'), 'assigned date (Manila) and system tag');
  ok(h.includes('Switched off') && h.includes("A switched-off account can't be given a site."), 'the switched-off card');
  eq((h.match(/data-dr-act="sup-assign"/g) || []).length, 2, 'no Assign on the switched-off card');
  ok(h.includes('Ana &lt;Reyes&gt;') && h.includes('<table class="dr-log-t">'), 'the log is a table, names escaped');
  await p.tap('site-assign', { site: 'pm:' + G_SITE_B });
  eq(p.log.filter((x) => x[0] === 'assignSite').length, 0, 'no supervisor picked, no call');
  await p.fire('input', { drF: 'uassign', site: 'pm:' + G_SITE_B }, { value: G_SUP2 });
  await p.tap('site-assign', { site: 'pm:' + G_SITE_B });
  eq(p.log.filter((x) => x[0] === 'assignSite').map((x) => x.slice(1)), [[G_SUP2, 'pm', G_SITE_B]], 'Assign gives the site to the picked supervisor');
});
atest('G19 moving a site opens the Move box, never the browser pop-up; Cancel does nothing, Move site moves once', async () => {
  const p = gPage({ supImpl: gSupList }); await p.start();
  const el = p.custom('supervisors');
  ok(el.innerHTML.includes('Sample Residence · with Ramon Cruz') && el.innerHTML.includes('Office &lt;Fit-out&gt; · no supervisor'), 'the picker says who has each site');
  await p.fire('input', { drF: 'assign', sup: G_SUP2 }, { value: 'pc:' + G_SITE_A });
  await p.tap('sup-assign', { sup: G_SUP2 });
  ok(el.innerHTML.includes('Move Sample Residence?') && el.innerHTML.includes('role="dialog"'), 'the Move box');
  ok(el.innerHTML.includes('Ramon Cruz stops seeing this site on the phone.'), 'it names who loses the site');
  eq(p.log.filter((x) => x[0] === 'confirm').length, 0, 'no browser pop-up');
  eq(p.log.filter((x) => x[0] === 'assignSite').length, 0, 'nothing moved yet');
  await p.tap('move-stay');
  ok(el.innerHTML.includes('role="dialog"'), 'a tap inside the box keeps it open');
  await p.tap('move-cancel');
  ok(!el.innerHTML.includes('role="dialog"'), 'Cancel closes it');
  eq(p.log.filter((x) => x[0] === 'assignSite').length, 0, 'Cancel moves nothing');
  await p.fire('input', { drF: 'assign', sup: G_SUP2 }, { value: 'pc:' + G_SITE_A });
  await p.tap('sup-assign', { sup: G_SUP2 });
  await p.fire('keydown', {}, { key: 'Escape' });
  ok(!el.innerHTML.includes('role="dialog"'), 'Escape closes it');
  await p.fire('input', { drF: 'assign', sup: G_SUP2 }, { value: 'pc:' + G_SITE_A });
  await p.tap('sup-assign', { sup: G_SUP2 });
  await p.tap('move-go');
  eq(p.log.filter((x) => x[0] === 'assignSite').map((x) => x.slice(1)), [[G_SUP2, 'pc', G_SITE_A]], 'Move site moves it once');
});

// Final review of 0133: attendance (Time In) still lists Active Project Management projects only, so a
// Ready / Pending / On Hold site shows nobody timed in. The docs must say so, so nobody reads 0 as "nobody came".
test('G17 docs: 0133 records that attendance still lists Active Project Management projects only', () => {
  const said = /attendance still lists active project management projects only/i;
  const schema = read('docs/DATABASE_SCHEMA.md'), at = schema.indexOf('### 0133: ');
  ok(at >= 0 && said.test(schema.slice(at, schema.indexOf('\n## ', at))), 'DATABASE_SCHEMA.md 0133 section');
  ok(said.test(read('docs/superpowers/specs/2026-12-09-site-supervision-pm-projects-design.md')), '0133 design');
  const parent = read('docs/superpowers/specs/2026-12-06-site-supervisor-daily-report-design.md'), p = parent.indexOf('**Since 0133');
  ok(p >= 0 && said.test(parent.slice(p, parent.indexOf('\n\n', p))), 'the parent spec §6 pointer');
});

// ── Q. Target completion bar (0134, owner 9 Dec 2026) ───────────────
// Calendar days from the site's start to its target date (Project Control's new
// Start date / Target completion boxes; Project Management's Start / Planned End).
// Never the BOQ %, never a peso.
console.log('\nQ. Target completion bar');
test('Q1 targetBar: running, near the target, on the day, past it, before the start', () => {
  const tb = (s, t, d) => SRC.targetBar({ start_date: s, target_date: t }, d);
  const run = tb('2026-11-01', '2027-01-29', '2026-12-06');
  eq([run.state, run.left, run.right, run.target], ['run', 'Day 36 of 90', '54 days left', '29 Jan 2027']);
  eq(run.pct, 40, 'day 36 of 90 = 40%');
  eq(tb('2026-11-01', '2026-12-20', '2026-12-06').state, 'near', '14 days left is near');
  eq(tb('2026-11-01', '2026-12-21', '2026-12-06').state, 'run', '15 days left is not');
  eq(tb('2026-11-01', '2026-12-07', '2026-12-06').right, '1 day left');
  const today = tb('2026-11-01', '2026-12-06', '2026-12-06');
  eq([today.state, today.right, today.pct], ['near', 'Target is today', 100]);
  const late = tb('2026-11-01', '2026-11-24', '2026-12-06');
  eq([late.state, late.left, late.right, late.pct], ['late', 'Day 36 of 24', '12 days past target', 100]);
  eq(tb('2026-11-01', '2026-12-05', '2026-12-06').right, '1 day past target');
  const before = tb('2027-01-05', '2027-04-29', '2026-12-06');
  eq([before.state, before.left, before.right, before.pct], ['before', 'Starts 5 Jan 2027', '115 days total', 0]);
  eq(tb('2026-12-06', '2026-12-06', '2026-12-06').left, 'Day 1 of 1', 'a one-day job');
  eq(tb('2028-02-28', '2028-03-01', '2028-02-29').left, 'Day 2 of 3', 'leap day counts');
});
test('Q2 targetBar: a missing, wrong or backwards date is "none" and guesses no number', () => {
  const tb = (s, t, d) => SRC.targetBar({ start_date: s, target_date: t }, d || '2026-12-06');
  const none = tb(null, null);
  eq([none.state, none.target, none.note, none.label], ['none', 'Not set', 'The office hasn’t set the dates yet.', 'No target date set']);
  eq(tb('2026-11-01', null).note, 'The office hasn’t set a target date yet.');
  const noStart = tb(null, '2027-01-29');
  eq([noStart.state, noStart.target, noStart.note], ['none', '29 Jan 2027', 'The office hasn’t set a start date yet.']);
  eq(tb('2027-02-01', '2027-01-31').note, 'The office needs to check the dates.');
  for (const bad of ['2026-02-30', '12/04/2026', '', '2026-13-01']) eq(tb(bad, '2027-01-29').state, 'none', JSON.stringify(bad));
  eq(SRC.targetBar(undefined, '2026-12-06').state, 'none', 'no site');
  for (const d of ['', null, undefined]) eq(SRC.targetBar({ start_date: '2026-11-01', target_date: '2027-01-29' }, d).state, 'none', 'no day from the server: ' + d);
  for (const b of [none, noStart]) ok(!('left' in b) && b.pct === 0, 'no numbers guessed');
});
atest('Q3 the green card draws the bar from the site’s dates; the white rows do not', async () => {
  const p = fPhone({ home: fHomeData({ sites: [
    { system: 'pc', project_id: F_SITE_A, name: 'Sample Residence', status: 'not_sent', start_date: '2026-11-01', target_date: '2027-01-29' },
    { system: 'pm', project_id: F_SITE_B, name: 'Mabalacat Kiosk', status: 'sent', report_id: 'r1', kind: 'report', sent_at: '2026-12-06T08:42:00Z', start_date: '2026-11-01', target_date: '2027-01-29' }
  ] }) });
  await p.start();
  const h = p.host.innerHTML;
  eq((h.match(/class="sr-tb /g) || []).length, 1, 'one bar, on the green card only');
  ok(h.includes('data-tb="run"') && h.includes('<span class="sr-tb-k">Target completion</span>'), 'running bar');
  ok(h.includes('29 Jan 2027') && h.includes('Day 36 of 90') && h.includes('54 days left'), 'the words');
  ok(h.includes('class="sr-tb-fill" style="width:40%"'), 'the tape is 40% long');
  ok(h.includes('class="sr-cw-arm"') && h.includes('left:clamp(0px, calc(40% - 34px), calc(100% - 54px))'), 'the worker hammers at the end of the tape');
  ok(h.includes('role="img" aria-label="Day 36 of 90, 54 days left, target 29 Jan 2027"'), 'a screen reader hears one line');
  ok(h.indexOf('sr-hero-go') < h.indexOf('class="sr-tb ') && h.indexOf('class="sr-tb ') < h.indexOf('sr-hero-foot'), 'between the title and the Due line');
});
atest('Q4 late: the tape stops, the worker sweats; before: he waits; none: a cone and no worker', async () => {
  const draw = async (s, t) => {
    const p = fPhone({ home: fHomeData({ sites: [{ system: 'pc', project_id: F_SITE_A, name: 'Sample Residence', status: 'late', start_date: s, target_date: t }] }) });
    await p.start(); return p.host.innerHTML;
  };
  const late = await draw('2026-11-01', '2026-11-24');
  ok(late.includes('data-tb="late"') && late.includes('sr-tb-fill is-stopped') && late.includes('sr-cw-sweat') && late.includes('sr-cw-arm sr-cw-fast') && late.includes('right:18px'), 'late');
  ok(late.includes('12 days past target'), 'late words');
  const near = await draw('2026-11-01', '2026-12-10');
  ok(near.includes('data-tb="near"') && near.includes('sr-cw-arm sr-cw-fast') && !near.includes('sr-cw-sweat'), 'near: faster, no sweat');
  const before = await draw('2027-01-05', '2027-04-29');
  ok(before.includes('data-tb="before"') && before.includes('sr-cw-rest') && before.includes('sr-cw-idle') && !before.includes('sr-tb-fill') && !before.includes('sr-cw-arm'), 'before');
  const none = await draw(null, null);
  ok(none.includes('data-tb="none"') && none.includes('sr-tb-cone') && !none.includes('class="sr-cw"') && !none.includes('sr-tb-fill'), 'none: cone, no worker');
  ok(none.includes('Not set') && none.includes('The office hasn’t set the dates yet.'), 'none words');
});
test('Q5 the bar never reads the BOQ or a peso, and the animation stops for reduced motion', () => {
  const core = read('js/site-report-core.js'), phone = read('js/site-report-phone.js');
  const fn = core.slice(core.indexOf('function targetBar('), core.indexOf('const pure = {'));
  const html = phone.slice(phone.indexOf('const CW_BODY'), phone.indexOf('function siteCard('));
  ok(fn.length > 200 && html.length > 200, 'slices found');
  for (const src of [fn, html]) {
    ok(!/boq|completion_pct|percent_complete|accomplish/i.test(src.replace(/\/\/.*$/gm, '')), 'no BOQ field');
    ok(!/[₱]|amount|peso|contract/i.test(src.replace(/\/\/.*$/gm, '')), 'no money');
  }
  ok(/start_date/.test(fn) && /target_date/.test(fn), 'reads the two dates');
  const css = read('css/site-report.css');
  const rm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  for (const c of ['.sr-tb-fill', '.sr-cw-arm', '.sr-cw-bob', '.sr-cw-hit', '.sr-cw-idle', '.sr-cw-sweat']) ok(rm.slice(0, rm.indexOf('}') + 1).includes(c), c + ' stops');
});
test('Q6 Project Control form: Start date and Target completion boxes, saved as days, target not before start', () => {
  const html = read('admin.html'), exp = read('js/expenses-module.js');
  for (const id of ['folderStartDate', 'folderTargetDate', 'editFolderStartDate', 'editFolderTargetDate'])
    ok(new RegExp('<input type="date" id="' + id + '">').test(html), id);
  const create = exp.slice(exp.indexOf('async function handleCreateFolder('), exp.indexOf('function openEditFolderModal('));
  const edit = exp.slice(exp.indexOf('async function handleEditFolder('), exp.indexOf('async function handleEditFolder(') + 2500);
  ok(/_folderDatesRead\('folderStartDate', 'folderTargetDate'\)/.test(create) && /_folderDatesPatch\(dates, false\)/.test(create), 'create saves the dates');
  ok(/_folderDatesRead\('editFolderStartDate', 'editFolderTargetDate'\)/.test(edit) && /_folderDatesPatch\(dates, /.test(edit), 'edit saves the dates');
  ok(create.indexOf('dates.error') < create.indexOf(".collection('folders').add("), 'a backwards pair stops the create before it saves');
  ok(edit.indexOf('dates.error') < edit.indexOf(".collection('folders').doc("), 'and the edit');
  // The helpers themselves, run in a sandbox.
  const vm2 = vm;
  const helpers = exp.slice(exp.indexOf('function _folderDatesRead('), exp.indexOf('async function handleCreateFolder('));
  const els = { s: { value: '' }, t: { value: '', setAttribute(k, v) { this[k] = v; } } };
  const sb = { document: { getElementById: (id) => (id === 'S' ? els.s : id === 'T' ? els.t : null) } };
  vm2.createContext(sb); vm2.runInContext(helpers + ';this.R=_folderDatesRead;this.P=_folderDatesPatch;', sb);
  const run = (s, t, had) => { els.s.value = s; els.t.value = t; const d = sb.R('S', 'T'); return [d.error ? 'error' : 'ok', sb.P(d, had), els.t['aria-invalid']]; };
  eq(run('', '', false), ['ok', {}, 'false'], 'blank: nothing new is saved');
  eq(run('', '', true), ['ok', { startDate: null, targetEndDate: null }, 'false'], 'cleared: saved as null');
  eq(run('2026-11-01', '2027-01-29', false), ['ok', { startDate: '2026-11-01', targetEndDate: '2027-01-29' }, 'false']);
  eq(run('', '2027-01-29', false), ['ok', { startDate: null, targetEndDate: '2027-01-29' }, 'false'], 'target alone');
  eq(run('2027-02-01', '2027-01-31', false)[0], 'error', 'target before start');
  eq(run('2027-02-01', '2027-01-31', false)[2], 'true', 'the box is marked');
  eq(run('2027-01-31', '2027-01-31', false)[0], 'ok', 'same day is fine');
  // The open form fills the boxes from the folder.
  const open = exp.slice(exp.indexOf('function openEditFolderModal('), exp.indexOf('async function handleEditFolder('));
  ok(/editFolderStartDate[\s\S]*f\.startDate/.test(open) && /editFolderTargetDate[\s\S]*f\.targetEndDate/.test(open), 'Edit fills both boxes');
});
test('Q7 Project Control shows the target date under the project name; the money functions never read it', () => {
  const pc = read('js/portal-app.compiled.js');
  ok(/targetDate: String\(folder\.targetEndDate \|\| ""\)\.slice\(0, 10\)/.test(pc), 'buildProject carries it');
  ok(/className: "pc-target" }, "Target " \+ _pcDayLabel\(project\.targetDate\)/.test(pc), 'the header line');
  for (const f of ['_projSpent', '_projEarned', '_projMargin', '_recognisedProfit']) {
    const at = pc.indexOf('function ' + f + '('), body = pc.slice(at, pc.indexOf('\n}', at));
    ok(at >= 0 && !/targetDate|targetEndDate|startDate/.test(body), f + ' stays free of the dates');
  }
});

// ── R. Quick report: the plan follows the work (24 Dec 2026) ────────
// Spec: docs/superpowers/specs/2026-12-24-quick-report-need-alerts-design.md §4
console.log('\nR. Quick report: plan and crew');
const R_W1 = '11111111-1111-4111-8111-111111111111', R_W2 = '22222222-2222-4222-8222-222222222222', R_W3 = '33333333-3333-4333-8333-333333333333';
const rDraft = (work, plan) => Object.assign(SRC.newDraft({ day: '2026-12-24' }), {
  work: work.map((t) => ({ text: t, boq_item_id: null, from_plan: false, state: null, reason: null, note: '' })),
  plan: (plan || []).map((t) => ({ text: t, boq_item_id: null }))
});
const rPlan = (d) => d.plan.map((p) => p.text);
const rWhy = (d) => d.plan.map(SRC.planWhy);

test('R1 Ongoing and Not yet put the line in the plan at once, with a label; the BOQ item comes along', () => {
  const d = rDraft(['Tile laying', 'Paint primer', 'Doors']);
  d.work[0].boq_item_id = 'b1';
  SRC.setWorkState(d, 0, 'ongoing'); SRC.setWorkState(d, 1, 'not_yet'); SRC.setWorkState(d, 2, 'done');
  eq(rPlan(d), ['Tile laying', 'Paint primer']);
  eq(rWhy(d), ['still ongoing', 'not yet done']);
  eq(d.plan[0].boq_item_id, 'b1');
  SRC.setWorkState(d, 0, 'not_yet');
  eq([rPlan(d).length, rWhy(d)[0]], [2, 'not yet done'], 'the same line, a new label');
});
test('R2 Done or deleting the line takes it out again; the other lines stay', () => {
  const d = rDraft(['A1', 'B1', 'C1'], ['Mine']);
  [0, 1, 2].forEach((i) => SRC.setWorkState(d, i, 'ongoing'));
  SRC.setWorkState(d, 1, 'done');
  eq(rPlan(d), ['Mine', 'A1', 'C1']);
  SRC.removeWork(d, 0);
  eq([d.work.map((w) => w.text), rPlan(d)], [['B1', 'C1'], ['Mine', 'C1']]);
  SRC.setWorkState(d, 1, 'done');
  eq(rPlan(d), ['Mine'], 'the right line, although the rows moved');
});
test('R3 rewording the work rewords the plan, until the plan line was changed by hand', () => {
  const d = rDraft(['Tile']);
  SRC.setWorkState(d, 0, 'ongoing');
  eq(SRC.rewordWork(d, 0, 'Tile laying', 'b2'), true);
  eq([d.work[0].text, d.work[0].boq_item_id, d.plan[0].text, d.plan[0].boq_item_id], ['Tile laying', 'b2', 'Tile laying', 'b2']);
  eq(SRC.rewordWork(d, 0, 'Tile laying', 'b2'), false, 'nothing new, nothing to repaint');
  eq(SRC.editPlan(d, 0, 'Tile laying', 'b2'), false, 'the same text is not a change');
  eq(SRC.editPlan(d, 0, 'Grout the tiles', null), true);
  eq(rWhy(d), [''], 'theirs now: no label');
  eq(SRC.rewordWork(d, 0, 'Tiles', null), false);
  SRC.setWorkState(d, 0, 'not_yet');
  eq(rPlan(d), ['Grout the tiles'], 'not doubled by a second tap');
  SRC.setWorkState(d, 0, 'done');
  eq(rPlan(d), ['Grout the tiles'], 'not taken out either');
});
test('R4 ✕ keeps it out until Ongoing or Not yet is tapped again', () => {
  const d = rDraft(['Tile']);
  SRC.setWorkState(d, 0, 'ongoing');
  d.plan.splice(0, 1);
  SRC.rewordWork(d, 0, 'Tile laying', null);
  eq(rPlan(d), []);
  SRC.setWorkState(d, 0, 'ongoing');
  eq(rPlan(d), ['Tile laying']);
});
test('R5 text already in the plan is not added twice, and that line stays the supervisor\'s own', () => {
  const d = rDraft(['Tile laying'], ['  tile   LAYING ']);
  SRC.setWorkState(d, 0, 'ongoing');
  eq(d.plan.length, 1);
  SRC.setWorkState(d, 0, 'done');
  eq(d.plan.length, 1);
});
test('R6 the plan keeps its limit of 40 lines', () => {
  const d = rDraft(['One more'], Array.from({ length: 40 }, (_, i) => 'Line ' + i));
  SRC.setWorkState(d, 0, 'ongoing');
  eq(d.plan.length, 40);
});
test('R7 marked Ongoing before anything is typed: one plan line that follows the typing (Review Focus 1)', () => {
  const d = rDraft([''], ['']);
  SRC.setWorkState(d, 0, 'ongoing');
  SRC.rewordWork(d, 0, 'T', null); SRC.rewordWork(d, 0, 'Tile', null);
  eq(rPlan(d), ['', 'Tile']);
});
test('R8 the words beside a plan line never leave the phone; the link survives a saved draft', () => {
  const d = rDraft(['Tile', 'Doors']);
  SRC.setWorkState(d, 0, 'ongoing');
  eq(SRC.toBody(d).plan, [{ text: 'Tile', boq_item_id: null }]);
  eq(Object.keys(SRC.toBody(d).work[0]).sort(), ['boq_item_id', 'from_plan', 'note', 'reason', 'state', 'text']);
  ok(!('crewFrom' in SRC.toBody(d)));
  const again = JSON.parse(JSON.stringify(d));
  SRC.setWorkState(again, 1, 'ongoing');
  SRC.setWorkState(again, 0, 'done');
  eq(rPlan(again), ['Doors'], 'the ids do not collide after a reload');
});
test('R9 a sent report opens with its plan as sent; only a new tap adds, and Done still clears', () => {
  const work = (text, state) => ({ text, boq_item_id: null, from_plan: false, state, reason: null, note: '' });
  const d = SRC.newDraft({ day: '2026-12-24', last_crew: [R_W3], plan_from: '2026-12-23', report: { body: { kind: 'report',
    work: [work('Tile', 'ongoing'), work('Paint', 'ongoing'), work('Doors', 'done')], plan: [{ text: 'Tile', boq_item_id: null }, { text: 'Doors', boq_item_id: null }], crew: [R_W1] } } });
  eq(rPlan(d), ['Tile', 'Doors'], 'Paint was taken out before sending: it stays out');
  eq([d.crew, d.crewFrom], [[R_W1], null], 'its own crew');
  SRC.setWorkState(d, 1, 'ongoing');
  eq(rPlan(d), ['Tile', 'Doors', 'Paint']);
  SRC.setWorkState(d, 0, 'done');
  eq(rPlan(d), ['Doors', 'Paint']);
});
test('R10 a new report starts with the last crew and says which day it is from', () => {
  const start = { day: '2026-12-24', plan_from: '2026-12-23', plan: [], last_crew: [R_W1, R_W2] };
  eq([SRC.newDraft(start).crew, SRC.newDraft(start).crewFrom], [[R_W1, R_W2], '2026-12-23']);
  const none = SRC.newDraft(Object.assign({}, start, { last_crew: [] }));
  eq([none.crew, none.crewFrom], [[], null], 'no crew, no day');
  eq(SRC.newDraft({ day: '2026-12-24', plan_from: '2026-12-23', plan: [] }).crew, [], 'before 0148');
});
test('R11 someone who can no longer be picked leaves the crew (P6)', () => {
  const d = SRC.newDraft({ day: '2026-12-24', plan_from: '2026-12-23', last_crew: [R_W1, R_W2] });
  SRC.keepKnownCrew(d, { crew_choices: [{ id: R_W2, name: 'Ben' }] });
  eq([d.crew, d.crewFrom], [[R_W2], '2026-12-23']);
  SRC.keepKnownCrew(d, { crew_choices: [] });
  eq([d.crew, d.crewFrom], [[], null]);
});

// ── S. Quick report and alerts on the phone ─────────────────────────
console.log('\nS. Quick report and alerts on the phone');
const S_CREW = [{ id: R_W1, name: 'Ana Cruz', role: 'worker' }, { id: R_W2, name: 'Ben Reyes', role: 'worker' }, { id: R_W3, name: 'Carl Uy', role: 'worker' }];
const sStart = (over) => fStartData(Object.assign({ crew_choices: S_CREW, last_crew: [R_W2, R_W3], plan_from: '2026-12-05' }, over || {}));
const sSection = (p, from, to) => { const h = p.host.innerHTML, a = h.indexOf(from), b = to ? h.indexOf(to, a) : h.length; ok(a >= 0 && b > a, 'section ' + from); return h.slice(a, b); };
const sCrew = (p) => sSection(p, 'Who works tomorrow', 'What I need from the office');
const sPlan = (p) => sSection(p, 'Work planned for tomorrow', 'Who works tomorrow');
const sBody = (p) => p.log.filter((c) => c[0] === 'send').pop()[4];

atest('S1 a tap on Ongoing shows the plan line with its label, and it is sent', async () => {
  const p = fPhone({ start: sStart() }); await p.start();
  await p.tap('open', { site: '0' });
  ok(!sPlan(p).includes('Wall tiling'), 'not there yet');
  await p.tap('ws', { i: '0', v: 'ongoing' });
  ok(sPlan(p).includes('value="Wall tiling - CR 1"') && sPlan(p).includes('still ongoing'), 'line and label');
  await p.type('work.0.text', 'Wall tiling - CR 2');
  await p.files('photo');
  ok(sPlan(p).includes('value="Wall tiling - CR 2"'), 'follows the wording');
  await p.tap('send');
  eq(sBody(p).plan, [{ text: 'Wall tiling - CR 2', boq_item_id: null }]);
});
atest('S2 ✕ in the plan, deleting the work line, and a plan line changed by hand', async () => {
  const p = fPhone({ start: sStart() }); await p.start();
  await p.tap('open', { site: '0' });
  await p.tap('ws', { i: '0', v: 'not_yet' });
  ok(sPlan(p).includes('not yet done'));
  await p.tap('plan-del', { i: '0' });
  ok(!sPlan(p).includes('Wall tiling'));
  await p.tap('ws', { i: '0', v: 'not_yet' });
  await p.type('plan.0.text', 'Finish the grout');
  await p.tap('work-del', { i: '0' });
  ok(sPlan(p).includes('Finish the grout') && !sPlan(p).includes('not yet done'), 'theirs stays, without a label');
});
atest('S3 the crew row: same as the last report, ticked people first, + Add for the rest', async () => {
  const p = fPhone({ start: sStart() }); await p.start();
  await p.tap('open', { site: '0' });
  ok(sCrew(p).includes('2 workers · same as Sat 5 Dec'), 'count and day');
  eq((sCrew(p).match(/sr-chip sel/g) || []).length, 2);
  ok(!sCrew(p).includes('Ana Cruz') && sCrew(p).includes('data-act="crew-more"'), 'the rest is behind + Add');
  await p.tap('crew-more');
  ok(sCrew(p).includes('Ana Cruz') && !sCrew(p).includes('data-act="crew-more"'));
  await p.tap('crew', { id: R_W1 });
  ok(sCrew(p).includes('3 workers') && !sCrew(p).includes('same as'), 'no longer the same');
});
atest('S4 an unticked person stays on screen, so a wrong tap is easy to undo', async () => {
  const p = fPhone({ start: sStart() }); await p.start();
  await p.tap('open', { site: '0' });
  await p.tap('crew', { id: R_W2 });
  ok(sCrew(p).includes('Ben Reyes') && sCrew(p).includes('1 worker') && !sCrew(p).includes('1 workers'));
  ok(!sCrew(p).includes('Ana Cruz'), 'the rest still behind + Add');
});
atest('S5 no earlier report: nothing ticked, everyone shown, no + Add', async () => {
  const p = fPhone({ start: sStart({ last_crew: [], plan: [], plan_from: null }) }); await p.start();
  await p.tap('open', { site: '0' });
  ok(['Ana Cruz', 'Ben Reyes', 'Carl Uy'].every((n) => sCrew(p).includes(n)));
  ok(!sCrew(p).includes('crew-more') && !sCrew(p).includes('sr-chip sel') && !sCrew(p).includes('same as'));
});
atest('S6 a worker switched off after the morning draft does not block the evening report (Review Focus 2)', async () => {
  const p = fPhone({ start: sStart({ crew_choices: [S_CREW[2]], last_crew: [R_W3] }) }); await p.start();
  const old = SRC.newDraft(sStart()); old.pendingNeeds = [];
  p.store['sr-draft:' + F_U2 + ':pc:' + F_SITE_A + ':' + F_DAYKEY] = JSON.stringify(old);
  await fFillGood(p);
  await p.tap('send');
  eq(sBody(p).crew, [R_W3]);
});
atest('S7 a draft already on the phone keeps its own crew, not the last report\'s', async () => {
  const p = fPhone({ start: sStart() }); await p.start();
  const mine = SRC.newDraft(sStart()); mine.crew = [R_W1]; mine.crewFrom = null; mine.pendingNeeds = [];
  p.store['sr-draft:' + F_U2 + ':pc:' + F_SITE_A + ':' + F_DAYKEY] = JSON.stringify(mine);
  await p.tap('open', { site: '0' });
  ok(sCrew(p).includes('Ana Cruz') && !sCrew(p).includes('Ben Reyes') && !sCrew(p).includes('same as'));
});
test('S8 one switch for the reminder and the answers', () => {
  const src = read('js/site-report-phone.js');
  ok(src.includes('Alerts on this phone') && src.includes("The 4:30 PM reminder and the office’s answers"), 'the words');
  ok(!src.includes('Turn on the 4:30 PM reminder'));
});
atest('S9 a tapped alert opens the Needs tab with fresh news and keeps a half-typed ask', async () => {
  const p = fPhone(); await p.start();
  await p.tap('ask');
  await p.type('nf.title', 'Sand 3 cu.m');
  const homes = () => p.log.filter((c) => c[0] === 'home').length, before = homes();
  p.sb.SiteReportPhone.openTab('needs'); await fFlush();
  eq(homes(), before + 1, 'asked again');
  ok(p.host.innerHTML.includes('class="on" aria-current="page"') && /data-v="needs" class="on"/.test(p.host.innerHTML), 'Needs tab');
  ok(p.host.innerHTML.includes('value="Sand 3 cu.m"'), 'the typed need is still there');
});
atest('S10 with a report open, a tapped alert leaves it open (Review Focus 3)', async () => {
  const p = fPhone(); await p.start();
  await p.tap('open', { site: '0' });
  await p.type('work.0.text', 'Half typed');
  p.sb.SiteReportPhone.openTab('needs'); await fFlush();
  ok(p.host.innerHTML.includes('data-act="send"') && p.host.innerHTML.includes('Who works tomorrow'), 'still the report');
  await p.tap('to-home');
  ok(/data-v="needs" class="on"/.test(p.host.innerHTML), 'Back shows what the alert was about');
  const q = fPhone(); await q.start();
  await fFillGood(q); await q.tap('send');
  q.sb.SiteReportPhone.openTab('needs'); await fFlush();
  ok(/data-v="needs" class="on"/.test(q.host.innerHTML), 'a sent report holds nothing back');
});

// ── U. Daily Reports: need alerts ───────────────────────────────────
console.log('\nU. Daily Reports: need alerts');
atest('U1 "Alert this device" is in the header of every tab, and wired; without phone-alerts.js nothing breaks', async () => {
  const wired = [];
  const p = gPage({ setup: (sb) => { sb.PhoneAlerts = { deviceSwitchHtml: () => '<i id="al"></i>', wireDeviceSwitch: (h) => wired.push(h) }; } });
  await p.start();
  for (const t of ['today', 'needs', 'history', 'supervisors']) {
    const before = wired.length;
    p.cfg().onTab(t); await fFlush();
    ok(p.cfg().tab === t && p.cfg().headHtml.includes('<i id="al"></i>'), t);
    ok(wired.length > before && wired[wired.length - 1] === p.host, t + ' wired after it is drawn');
  }
  const bare = gPage(); await bare.start();
  ok(bare.cfg().headHtml.includes('data-dr-act="print"'));
});
atest('U2 an alert opens the page on Needs; the next ordinary opening is on Today again', async () => {
  const p = gPage({ setup: (sb) => { sb.switchView = (v) => { p.log.push(['view', v]); sb.initDailyReports(p.host); }; } });
  p.host.style.display = 'none';
  p.sb.DailyReportsAdmin.openNeeds(); await fFlush();
  eq([p.log.filter((c) => c[0] === 'view'), p.cfg().tab], [[['view', 'dailyReports']], 'needs']);
  await p.start();
  eq(p.cfg().tab, 'today');
});
atest('U3 already on the page: a half-typed need answer and an unsaved email list stay (Review Focus 3)', async () => {
  const need = { id: 'n1', need_type: 'delivery', title: 'Cement', needed_by: '2026-12-08', status: 'handling', raised_by: { name: 'Ana' }, handler: { name: 'Mark' }, site: { name: 'Sample Residence' } };
  const p = gPage({ board: { waiting: [], handling: [need], done_week: [] }, setup: (sb) => { sb.switchView = () => { throw new Error('the page must not start again'); }; } });
  await p.start();
  p.cfg().onTab('needs');
  const el = { innerHTML: '' };
  p.cfg().onCustom(el);
  await p.tap('done-open', { id: 'n1' });
  await p.fire('input', { drF: 'need.text' }, { value: 'Arrives 2 PM' });
  const days = () => p.log.filter((c) => c[0] === 'day').length, before = days();
  p.sb.DailyReportsAdmin.openNeeds(); await fFlush();
  p.cfg().onCustom(el);
  ok(el.innerHTML.includes('value="Arrives 2 PM"'), 'still typed');
  eq([p.cfg().tab, days()], ['needs', before + 1], 'and the list is fresh');
  eq(p.sb.DailyReportsAdmin.mayLeave(), true);
  eq(p.log.filter((c) => c[0] === 'confirm').length, 1, 'leaving the page asks');
  p.host.style.display = 'none';
  p.sb.DailyReportsAdmin.mayLeave();
  eq(p.log.filter((c) => c[0] === 'confirm').length, 1, 'another page is open: nothing to lose here');
});
atest('U4 closing a report with a typed reply asks first; with none it just closes', async () => {
  const p = gPage({ confirm: false, dayData: () => gDay({ sites: [gSite({ report_id: 'rep-1' })] }) }); await p.start();
  const row = p.cfg().groups.reduce((a, g) => a.concat(g.rows), [])[0];
  const ta = { value: '' };
  const panel = { dataset: { svId: row.id }, innerHTML: '', querySelector: (q) => (q === '[data-dr-reply]' ? ta : null) };
  p.cfg().onSelect(row.id, panel); await fFlush();
  eq(panel.svGuard(), true);
  eq(p.log.filter((c) => c[0] === 'confirm').length, 0);
  ta.value = 'Please send';
  eq(panel.svGuard(), false, 'stays open');
});

Promise.all(asyncTests).then(() => {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
});
