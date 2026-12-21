// ═════════════════════════════════════════════════
// ITEM PHOTOS ON THE OFFICIAL LIST (0140) — ON PGLITE
//   npm run test:sql
// SETUP: PGlite with an auth schema, roles anon / authenticated, stand-ins for
// Storage, the Requests tables 0140 reads (minimal), and the functions it
// builds on lifted VERBATIM from their migrations (0002, 0051, 0085, 0090),
// 0090's worker policy on storage.objects included. Then 0140 VERBATIM, twice.
// ═════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { ROOT } from './ll_base.mjs';
import { fnText } from './pr_base.mjs';

const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
const M02 = mig('0002_rls.sql');
const M51 = mig('0051_attendance_worker_owner.sql');
const M85 = mig('0085_workmate_requests.sql');
const M90 = mig('0090_workmate_item_history.sql');
const M140 = mig('0140_catalog_item_photos.sql');
const policy = (src, name) => {
  const m = src.match(new RegExp('create policy "' + name + '"[\\s\\S]*?;'));
  if (!m) throw new Error('policy ' + name + ' not found');
  return m[0];
};

const id = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const OWNER = id(1), STAFF = id(2), OTHER = id(3), AMY = id(11), FAR = id(12), CLIENT = id(13);
// Items: with a cover; with none; cover retired; switched off; another company's; asked for by Amy before.
const PIPE = id(21), BARE = id(22), RETIRED = id(23), OFF = id(24), THEIRS = id(25), ASKED = id(26);
const photo = (owner, item, n) => `${owner}/${item}/${id(n)}.jpg`;
const P_COVER = photo(OWNER, PIPE, 31), P_SECOND = photo(OWNER, PIPE, 32), P_UNRECORDED = photo(OWNER, PIPE, 33);
const P_RETIRED = photo(OWNER, RETIRED, 34), P_OFF = photo(OWNER, OFF, 35), P_THEIRS = photo(OTHER, THEIRS, 36);
const P_ASKED = photo(OWNER, ASKED, 37), P_ASKED_2 = photo(OWNER, ASKED, 38);
const FILES = [P_COVER, P_SECOND, P_UNRECORDED, P_RETIRED, P_OFF, P_THEIRS, P_ASKED, P_ASKED_2];

const SETUP = `
create role anon; create role authenticated;
create schema auth;
grant usage on schema auth, public to anon, authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create table profiles (id uuid primary key, role text, owner_id uuid, status text default 'active', allowed_modules jsonb);
create table folders (id uuid primary key default gen_random_uuid(), owner_id uuid not null, name text, parent_folder_id uuid references folders(id), completed_at timestamptz);
create table pr_project_settings (folder_id uuid primary key references folders(id), allow_history boolean not null default false);
create table pr_catalog_items (id uuid primary key, owner_id uuid not null, kind text not null default 'material', name text not null,
  spec text not null default '', unit text not null default 'pc', category text not null default '', active boolean not null default true);
create table pr_photos (id uuid primary key);
create table pr_item_refs (id uuid primary key, owner_id uuid, catalog_item_id uuid, folder_id uuid, work_folder_id uuid, ref_date date,
  date_precision text, description text, source_note text, retired_at timestamptz, created_at timestamptz default now());
create table pr_requests (id uuid primary key, owner_id uuid, requester_id uuid, folder_id uuid, work_folder_id uuid, status text default 'submitted', received_at timestamptz default now());
create table pr_lines (id uuid primary key, request_id uuid references pr_requests(id), catalog_item_id uuid, unit text default 'pc', status text default 'open');
create table pr_line_portions (line_id uuid, quantity numeric, pending_reduction numeric default 0);
${M90.match(/create table if not exists pr_gallery_photos \([\s\S]*?\n\);/)[0]}
${M90.match(/create unique index if not exists pr_gallery_one_cover[^;]*;/)[0]}
${fnText(M02, 'auth_role')}
${fnText(M02, 'is_owner')}
${fnText(M02, 'is_staff')}
${fnText(M51, 'attendance_data_owner')}
${fnText(M85, 'pr_is_requester')}
${fnText(M85, 'pr_catalog')}
revoke all on function pr_catalog() from public, anon;
grant execute on function pr_catalog() to authenticated;
${fnText(M90, 'pr_history_open')}
${fnText(M90, 'pr_history_entries')}
${fnText(M90, 'pr_can_read_gallery_path')}
revoke all on function pr_can_read_gallery_path(text) from public, anon;
grant execute on function pr_can_read_gallery_path(text) to authenticated;
create schema storage;
grant usage on schema storage to anon, authenticated;
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant select on storage.objects to anon, authenticated;
${policy(M90, 'item-gallery: workers read approved')}
`;

const SEED = `
insert into profiles (id, role, owner_id, status) values
  ('${OWNER}', 'owner', null, 'active'), ('${STAFF}', 'staff', '${OWNER}', 'active'), ('${OTHER}', 'owner', null, 'active'),
  ('${AMY}', 'worker', '${OWNER}', 'active'), ('${FAR}', 'worker', '${OTHER}', 'active'), ('${CLIENT}', 'client', '${OWNER}', 'active');
insert into folders (id, owner_id, name) values ('${id(41)}', '${OWNER}', 'Barlin');
insert into pr_catalog_items (id, owner_id, kind, name, spec, category, active) values
  ('${PIPE}', '${OWNER}', 'material', 'Pipe', '1/2 in', 'Plumbing', true), ('${BARE}', '${OWNER}', 'material', 'Bare', '', 'Plumbing', true),
  ('${RETIRED}', '${OWNER}', 'tool', 'Retired', '', '', true), ('${OFF}', '${OWNER}', 'material', 'Off', '', '', false),
  ('${THEIRS}', '${OTHER}', 'material', 'Theirs', '', '', true), ('${ASKED}', '${OWNER}', 'material', 'Asked', '', '', true);
insert into pr_gallery_photos (owner_id, catalog_item_id, storage_path, source, is_cover, checklist_confirmed, approved_by) values
  ('${OWNER}', '${PIPE}', '${P_COVER}', 'upload', true, true, '${OWNER}'), ('${OWNER}', '${PIPE}', '${P_SECOND}', 'upload', false, true, '${OWNER}'),
  ('${OWNER}', '${OFF}', '${P_OFF}', 'upload', true, true, '${OWNER}'), ('${OTHER}', '${THEIRS}', '${P_THEIRS}', 'upload', true, true, '${OTHER}'),
  ('${OWNER}', '${ASKED}', '${P_ASKED}', 'upload', true, true, '${OWNER}'), ('${OWNER}', '${ASKED}', '${P_ASKED_2}', 'upload', false, true, '${OWNER}');
insert into pr_gallery_photos (owner_id, catalog_item_id, storage_path, source, status, checklist_confirmed, approved_by, retired_by, retired_at, retire_reason) values
  ('${OWNER}', '${RETIRED}', '${P_RETIRED}', 'upload', 'retired', true, '${OWNER}', '${OWNER}', now(), 'shows a price');
insert into storage.objects (bucket_id, name) values ${FILES.map((f) => `('item-gallery', '${f}')`).join(', ')};
insert into pr_requests (id, owner_id, requester_id, folder_id, work_folder_id) values ('${id(51)}', '${OWNER}', '${AMY}', '${id(41)}', '${id(41)}');
insert into pr_lines (id, request_id, catalog_item_id) values ('${id(52)}', '${id(51)}', '${ASKED}');
`;

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function assert(c, m) { if (!c) throw new Error(m); }
function eq(a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'not equal') + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); }

const db = new PGlite();
async function as(uid, role = 'authenticated') {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false); set role ${role};`);
}
const rows = async (sql) => (await db.query(sql)).rows;
const files = async () => (await rows(`select name from storage.objects where bucket_id = 'item-gallery' order by name`)).map((r) => r.name);

await db.exec(SETUP);
await db.exec(SEED);

await as(AMY);
const before = await rows('select * from pr_catalog()');
const readableBefore = await files();

await db.exec('reset role');
await db.exec(M140);
await db.exec(M140);   // idempotent

await test('before 0140 a worker got no photo with the list, and could open only photos of items asked for', async () => {
  assert(!('cover_path' in before[0]), 'the list had no cover_path');
  eq(readableBefore, [P_ASKED, P_ASKED_2].sort());
});

await test('the list is the same, in the same order, and each item brings its cover photo', async () => {
  await as(AMY);
  const after = await rows('select * from pr_catalog()');
  eq(after.map(({ cover_path, ...item }) => item), before, 'the list itself');
  eq(Object.fromEntries(after.map((r) => [r.name, r.cover_path])), { Asked: P_ASKED, Bare: null, Pipe: P_COVER, Retired: null });
});

await test('a worker opens the cover of any item on the list, asked for before or not', async () => {
  await as(AMY);
  const open = await files();
  assert(open.includes(P_COVER), 'the cover of an item never asked for');
  assert(open.includes(P_ASKED) && open.includes(P_ASKED_2), 'item history keeps every photo it had');
});

await test('still closed: a second photo, a retired one, an unrecorded file, a switched-off item, another company', async () => {
  await as(AMY);
  const open = await files();
  for (const p of [P_SECOND, P_RETIRED, P_UNRECORDED, P_OFF, P_THEIRS]) assert(!open.includes(p), 'readable: ' + p);
  eq(open, [P_COVER, P_ASKED, P_ASKED_2].sort());
});

await test("another company's worker gets only its own list and cover", async () => {
  await as(FAR);
  eq((await rows('select name, cover_path from pr_catalog()')), [{ name: 'Theirs', cover_path: P_THEIRS }]);
  eq(await files(), [P_THEIRS]);
});

await test('a client, and nobody signed in, get nothing', async () => {
  await as(CLIENT);
  eq(await rows('select * from pr_catalog()'), []);
  eq(await files(), []);
  await as('', 'anon');
  for (const sql of ['select * from pr_catalog()', `select pr_can_read_gallery_path('${P_COVER}')`]) {
    const m = await rows(sql).then(() => 'no error', (e) => e.message);
    assert(m.includes('permission denied'), `anon ran ${sql}: ${m}`);
  }
});

await test('retiring the cover closes it at once', async () => {
  await db.exec(`reset role; update pr_gallery_photos set status = 'retired', is_cover = false, retired_by = '${OWNER}', retired_at = now(), retire_reason = 'x' where storage_path = '${P_COVER}'`);
  await as(AMY);
  eq((await rows(`select cover_path from pr_catalog() where id = '${PIPE}'`)), [{ cover_path: null }]);
  assert(!(await files()).includes(P_COVER), 'a retired cover is still readable');
});

await test('both functions are security definer with a fixed search_path', async () => {
  await db.exec('reset role');
  eq(await rows(`select proname, prosecdef, proconfig from pg_proc where proname in ('pr_catalog', 'pr_can_read_gallery_path') order by 1`), [
    { proname: 'pr_can_read_gallery_path', prosecdef: true, proconfig: ['search_path=public'] },
    { proname: 'pr_catalog', prosecdef: true, proconfig: ['search_path=public'] },
  ]);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(failures.map((f) => ' - ' + f).join('\n')); process.exit(1); }
