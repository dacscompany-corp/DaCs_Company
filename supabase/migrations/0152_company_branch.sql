-- 0152 — Company branch: a Project Management job that is our own branch.
--
-- Some jobs (Los Churreros MCU, Los Churreros Crossroad) belong to the company and its
-- partners. Nobody is billed for them. The owner marks such a job on the project form;
-- from then on every screen shows its costs only.
-- Spec: docs/superpowers/specs/2026-12-28-company-branch-projects-design.md
--
--   is_branch is a switch, never an amount. Costs, payments and the budget already on
--   the job stay on file untouched; the screens leave the billing ones out.
--
--   Who may change it: an owner account only (is_owner(), 0002).          BRANCH_OWNER_ONLY
--   When: only while the job is open. A completed or terminated job keeps
--   the kind it was closed as; reopen it first, then change it.           BRANCH_CLOSED
--   Who can read a job is unchanged.
--
-- The guard also refuses the SQL editor, which is no owner account. To fix a wrong value
-- there: alter table construction_projects disable trigger cproj_branch_guard_trg, change
-- the row, then enable it again, all in one transaction.
--
-- Changes no row: every job starts as a client job. Safe to run twice.
-- Run it BEFORE the website that sends isBranch: without the column every project save fails.

alter table construction_projects add column if not exists is_branch boolean not null default false;
comment on column construction_projects.is_branch is
  'Our own branch: costs only, no client billing. Changed by an owner account while the job is open (cproj_branch_guard).';

create or replace function cproj_branch_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.is_branch is not true then return new; end if;
  elsif new.is_branch is not distinct from old.is_branch then
    return new;
  end if;
  -- is_owner() is NULL, not false, for an account with no role, so "not is_owner()" would let it through.
  if is_owner() is not true then raise exception 'BRANCH_OWNER_ONLY'; end if;
  if tg_op = 'UPDATE' and old.status in ('completed', 'terminated') then raise exception 'BRANCH_CLOSED'; end if;
  return new;
end;
$$;
revoke execute on function cproj_branch_guard() from public, anon, authenticated;

drop trigger if exists cproj_branch_guard_trg on construction_projects;
create trigger cproj_branch_guard_trg before insert or update on construction_projects
  for each row execute function cproj_branch_guard();

-- Refresh PostgREST's schema cache so the new column is usable immediately.
notify pgrst, 'reload schema';
