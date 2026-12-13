-- ════════════════════════════════════════════════════════════════════
-- 0135 — OJT hardening (final review of 0129)
-- ════════════════════════════════════════════════════════════════════
--
-- Owner decision, 10 Dec 2026 ("yes"): the database refuses profile edits
-- by OJT accounts. Three parts:
--   (a) profiles_admin_update no longer lets an OJT staff account edit
--       another person's profile (they could otherwise change a Worker's
--       role or status and so reach the attendance they may only look at).
--   (b) attendance_projects_for_worker() offers an Office to an OJT intern
--       only once the Office has a current enabled fence. Without one the
--       server refuses Time In (PROJECT_GEOFENCE_UNAVAILABLE) and the phone
--       retries that refusal forever.
--   (c) ojt_is(uuid) is no longer executable by authenticated: any signed-in
--       account could probe another person's OJT state. Every caller is a
--       security-definer function (or goes through ojt_caller()), so nothing
--       needs the grant.
--
-- Outside the money model, like all of attendance: no peso column, and
-- nothing here feeds Spent / Earned / Profit. Crew behaviour is unchanged.
--
-- Spec: docs/superpowers/specs/2026-12-03-ojt-office-attendance-design.md
-- Test: supabase/tests/ojt_office.pglite.mjs --with-0135
-- Run after 0129 (and after 0134, the highest number before this file).
-- Idempotent: safe to re-run.
-- ════════════════════════════════════════════════════════════════════

-- ── (a) OJT accounts cannot edit other people's profiles ─────────────
-- Live today: FOR UPDATE TO public, USING and WITH CHECK (is_owner() OR is_staff()).
-- Stays TO authenticated: ojt_caller() is granted to authenticated only, so an anon
-- evaluation would error. An anon update falls to profiles_update (id = auth.uid()),
-- which matches nothing. profiles_update (own row) and profiles_insert are not touched,
-- so an intern still updates their own profile (terms, first-login agreement).
drop policy if exists profiles_admin_update on profiles;
create policy profiles_admin_update on profiles
  for update to authenticated
  using ((is_owner() or is_staff()) and not ojt_caller())
  with check ((is_owner() or is_staff()) and not ojt_caller());

-- ── (b) An Office is offered to interns only once its fence is set ───
-- Starts from 0129's body (the live one). Only the Office branch changed (marked -- 0135);
-- the crew branches are byte-for-byte the same. Same fence rule the strict server check
-- uses: the newest fence at this moment (attendance_geofence_at) must be enabled.
-- No grant or revoke: create or replace keeps the live ACL.
create or replace function attendance_projects_for_worker()
 returns table(project_system text, project_id uuid, project_name text)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with cfg as (
    select coalesce(
      (select a.require_geofence from attendance_config a
        where a.owner_id = attendance_data_owner()),
      false
    ) as require_geofence
  ),
  who as (   -- 0129
    select coalesce((select p.role in ('worker', 'teamLeader') and ojt_is(p.id)
                       from profiles p where p.id = auth.uid()), false) as is_ojt
  )
  select 'pc'::text, f.id, f.name
    from folders f, cfg, who   -- 0129
   where f.owner_id = attendance_data_owner()
     and not who.is_ojt   -- 0129
     and f.parent_folder_id is null
     and coalesce(btrim(f.name), '') <> ''
     and (not cfg.require_geofence or exists (
       select 1 from attendance_project_geofence g
        where g.project_system = 'pc' and g.folder_id = f.id
          and g.owner_id = f.owner_id and g.enabled
     ))
     and not exists (
       select 1 from attendance_project_config h
        where h.project_system = 'pc' and h.folder_id = f.id
          and h.owner_id = f.owner_id and not h.attendance_enabled
     )
  union all
  select 'pm'::text, c.id, coalesce(nullif(btrim(c.project_name), ''), c.client_name)
    from construction_projects c, cfg, who   -- 0129
   where (c.owner_id is null or c.owner_id = attendance_data_owner())
     and not who.is_ojt   -- 0129
     and coalesce(c.status, 'active') = 'active'
     and coalesce(nullif(btrim(c.project_name), ''), c.client_name) is not null
     and (not cfg.require_geofence or exists (
       select 1 from attendance_project_geofence g
        where g.project_system = 'pm' and g.pm_project_id = c.id
          and g.owner_id = attendance_data_owner() and g.enabled
     ))
     and not exists (
       select 1 from attendance_project_config h
        where h.project_system = 'pm' and h.pm_project_id = c.id
          and h.owner_id = attendance_data_owner() and not h.attendance_enabled
     )
  union all   -- 0129: an OJT worker gets the active offices instead of sites, nobody else ever does
  select 'office'::text, o.id, o.name
    from att_offices o, who
   where who.is_ojt
     and o.owner_id = attendance_data_owner()
     and o.active
     -- 0135: only an Office whose newest fence is enabled (no fence, or a disabled one, is not offered)
     and coalesce((attendance_geofence_at('office', o.id, o.owner_id, now())).enabled, false)
  order by 3;
$function$;

-- ── (c) ojt_is(uuid) is not for signed-in callers ────────────────────
-- Callers (checked 10 Dec 2026): security-definer functions of 0129 (they run as the
-- function owner) and ojt_caller() (security definer). Policies use ojt_caller(), never ojt_is().
-- 0130's sr_is_ojt reads ojt_accounts itself. No JS or Dart file calls rpc('ojt_is').
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on function ojt_is(uuid) from authenticated';
  end if;
end $$;
