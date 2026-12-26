// ════════════════════════════════════════════════════════════════════
// THE MORNING PROGRESS REPORT (0149) — ITS DATABASE ON PGLITE
// Minimal stand-ins for the live tables 0149 reads, with the live helpers it
// calls lifted VERBATIM from their migrations (0002, 0113, 0120, 0129, 0130,
// 0132), so none of them can drift. Shared by morning_report.pglite.mjs and
// the end-to-end run. Nothing here talks to the live database.
// ════════════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { ROOT } from './ll_base.mjs';
import { fnText } from './pr_base.mjs';

const mig = (f) => fs.readFileSync(path.join(ROOT, 'supabase/migrations', f), 'utf8').replace(/\r\n/g, '\n');
export const M149_FILE = '0149_morning_progress_report.sql';
export const M149 = () => mig(M149_FILE);
const M113 = mig('0113_linked_labor.sql');
const M120 = mig('0120_weekly_reports.sql');
const M129 = mig('0129_ojt_office_attendance.sql');
const M130 = mig('0130_site_daily_report.sql');

// 0129's Time Out: the live body (its fingerprint was compared with live on 24 Dec 2026).
export const LIVE_TIME_OUT = (() => {
  const start = M129.indexOf('CREATE OR REPLACE FUNCTION public.attendance_time_out(');
  const end = M129.indexOf('end $function$;', start);
  if (start < 0 || end < 0) throw new Error('0129 attendance_time_out not found');
  return M129.slice(start, end + 'end $function$;'.length);
})();

export const SETUP = `
create role anon; create role authenticated; create role service_role;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase's own default grants: a migration that forgets a revoke fails the closed-table tests.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create table profiles (id uuid primary key, role text, owner_id uuid, status text,
  display_name text, email text, position text, allowed_modules jsonb);
create table folders (id uuid primary key default gen_random_uuid(), owner_id uuid not null, name text,
  parent_folder_id uuid references folders(id) on delete cascade, completed_at timestamptz);
create table construction_projects (id uuid primary key default gen_random_uuid(), project_name text, client_name text,
  owner_id uuid, status text);
create table attendance_project_config (id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  project_system text not null, folder_id uuid, pm_project_id uuid, attendance_enabled boolean not null default true);
create table attendance_project_geofence (id uuid primary key default gen_random_uuid(), owner_id uuid, project_system text,
  folder_id uuid, pm_project_id uuid, enabled boolean);
create table boq_documents (id uuid primary key default gen_random_uuid(), owner_id uuid, folder_id uuid,
  cost_items jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
create table settings (key text primary key, value jsonb, updated_at timestamptz default now());
create table sr_email_runs (id int primary key default 1 check (id = 1), last_run_at timestamptz not null, ready boolean not null);
create table attendance_config (owner_id uuid primary key, require_geofence boolean);
create table ojt_accounts (user_id uuid primary key);
create table att_offices (id uuid primary key default gen_random_uuid(), owner_id uuid not null, name text not null,
  active boolean not null default true);
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);

-- Live columns of attendance_records after 0129. Live's checks and foreign keys on the project columns are left out.
create table attendance_records (
  id uuid primary key default gen_random_uuid(), owner_id uuid, worker_id uuid, worker_name text,
  worker_position text, work_date date, session_seq smallint not null default 1, status text,
  timein_project_name text, timein_at timestamptz, timein_photo_path text, timein_description text,
  timein_lat double precision, timein_lng double precision, timein_accuracy_m double precision,
  timein_event_id uuid, timein_was_offline boolean, timein_received_at timestamptz,
  timeout_project_name text, timeout_at timestamptz, timeout_photo_path text, timeout_description text,
  timeout_lat double precision, timeout_lng double precision, timeout_accuracy_m double precision,
  timeout_event_id uuid unique, timeout_was_offline boolean, timeout_received_at timestamptz,
  total_minutes integer, created_at timestamptz default now(), updated_at timestamptz default now(),
  timein_project_system text, timein_folder_id uuid, timein_pm_project_id uuid, timein_office_id uuid,
  timeout_project_system text, timeout_folder_id uuid, timeout_pm_project_id uuid, timeout_office_id uuid,
  abandoned_by uuid, abandoned_at timestamptz, abandoned_note text,
  timein_location_status text, timein_distance_m double precision, timein_is_mock boolean,
  timein_geofence_lat double precision, timein_geofence_lng double precision, timein_geofence_radius_m numeric,
  timeout_location_status text, timeout_distance_m double precision, timeout_is_mock boolean,
  timeout_geofence_lat double precision, timeout_geofence_lng double precision, timeout_geofence_radius_m numeric,
  timein_trusted_at timestamptz, timeout_trusted_at timestamptz,
  timein_app_version integer, timeout_app_version integer,
  timeout_extra_photo_paths text[],
  constraint attendance_status_chk check (status in ('working', 'complete', 'abandoned')),
  constraint attendance_complete_chk check (status <> 'complete' or timeout_at is not null));

-- Stubs for the Time Out's own helpers: not what 0149 changes.
create function attendance_project_name(p_system text, p_id uuid, p_owner uuid)
  returns text language sql stable as $$ select 'Site A'::text $$;
create function attendance_check_location(
  p_project_system text, p_project_id uuid, p_owner uuid, p_at timestamptz,
  p_lat double precision, p_lng double precision, p_accuracy_m double precision,
  p_is_mock boolean, p_permission_denied boolean)
  returns table(status text, distance_m double precision, fence_lat double precision,
                fence_lng double precision, fence_radius_m numeric)
  language sql stable as
  $$ select 'verified'::text, null::double precision, null::double precision, null::double precision, null::numeric $$;
create function attendance_sane_trusted_at(p_trusted_at timestamptz)
  returns timestamptz language sql immutable as $$ select p_trusted_at $$;
create function attendance_location_refuses(p_status text, p_offline boolean, p_require boolean)
  returns boolean language sql immutable as $$ select false $$;
create function attendance_request_app_version()
  returns integer language sql stable as $$ select 1042 $$;

${fnText(M129, 'ojt_is')}
${fnText(M113, 'll_num')}
${fnText(M113, 'll_truthy')}
${fnText(M113, 'll_folder_progress')}
${fnText(M120, 'att_position_trade')}
${fnText(M130, 'sr_is_main_owner')}
${fnText(M130, 'sr_main_owner_company')}
revoke all on function sr_is_main_owner(), sr_main_owner_company(), ll_num(jsonb), ll_truthy(jsonb), ll_folder_progress(uuid)
  from public, anon, authenticated;
`;

/** A fresh database with 0149 applied (once by default; [times] 0 = before it). */
export async function freshDb({ times = 1 } = {}) {
  const db = new PGlite();
  await db.exec(SETUP);
  await db.exec(LIVE_TIME_OUT);
  for (let i = 0; i < times; i++) await db.exec(M149());
  return db;
}

/** Be a signed-in user (role authenticated), or the server itself (no uid). */
export async function as(db, uid) {
  await db.exec(`reset role; select set_config('test.uid', '${uid || ''}', false);`);
  if (uid) await db.exec('set role authenticated');
}
export async function asRole(db, role, uid = '') {
  await db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role ${role};`);
}
