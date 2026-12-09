-- ════════════════════════════════════════════════════════════════════
-- 0133 — Site supervision: Project Management projects in the site list
--
-- Owner decision 9 Dec 2026 (option A): every Project Management project that
-- is not finished can have a site supervisor — Pending Agreement, Ready to
-- Start, Active, On Hold, or no status. Completed and Terminated are left out
-- (compared lower-cased and trimmed). Until now (0130) only status 'active'
-- counted, and on 9 Dec 2026 no project had it, so none could be assigned.
--
-- Redefines sr_company_sites only. The Project Control half is 0130's text,
-- unchanged. Every site reader (assigning, the phone, the president's page,
-- reminders, report emails, photo folders) goes through this function.
-- A project that later becomes Completed or Terminated drops off by itself,
-- like a completed Project Control project; its past reports stay.
--
-- Reads construction_projects; writes nothing. Outside the money model.
-- Run after 0132. Design:
-- docs/superpowers/specs/2026-12-09-site-supervision-pm-projects-design.md
-- ════════════════════════════════════════════════════════════════════

-- The sites a company can have a supervisor on: running main project
-- folders (pc) and Project Management projects that are not finished (pm).
create or replace function sr_company_sites(p_owner uuid)
returns table (project_system text, project_id uuid, name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select 'pc'::text, f.id, btrim(f.name)
    from folders f
   where f.owner_id = p_owner and f.parent_folder_id is null and f.completed_at is null
     and nullif(btrim(f.name), '') is not null
  union all
  select 'pm'::text, c.id, coalesce(nullif(btrim(c.project_name), ''), btrim(c.client_name))
    from construction_projects c
   where (c.owner_id = p_owner or c.owner_id is null)
     and lower(btrim(coalesce(c.status, 'active'))) not in ('completed', 'terminated')
     and coalesce(nullif(btrim(c.project_name), ''), nullif(btrim(c.client_name), '')) is not null
$$;

revoke all on function sr_company_sites(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
