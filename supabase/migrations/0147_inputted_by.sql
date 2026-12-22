-- 0147 — "Inputted By": who entered a record, and when.
--
-- Every record a person adds is stamped by the DATABASE with the signed-in account
-- (auth.uid()), that account's full name as it was at the time, and the moment it
-- was entered. Nobody types their name, and no screen can forget to send it.
--
--   inputted_by       uuid         the account that created the row
--   inputted_by_name  text         its full name, frozen at that moment (survives a
--                                  rename or a deleted account)
--   inputted_at       timestamptz  when it was entered
--
-- The original inputter is KEPT: on every UPDATE the trigger copies the old values
-- back, so an edit by someone else (or a .set() upsert of a whole doc) can never
-- change them. The browser shim (js/supabase-config.js, INPUTTED_FIELDS) never
-- sends these columns either.
--
-- A row written with no signed-in user (service role, Edge Functions, cron) gets
-- null inputted_by / name: the screens then show nothing rather than a guess.
--
-- Outside the money model: a label only. It changes no amount, Spent, Earned or
-- Profit, and no RLS policy reads it.
--
-- Older rows: where a table already kept a creator id (`created_by`, uuid or a uuid
-- held as text) the stamp is filled from it and `created_at`; every other old row
-- stays null and reads as unknown — never guessed.
--
-- Idempotent: columns `if not exists`, trigger dropped and re-created, back-fill only
-- touches rows still null. Tables missing on a database are skipped.

create or replace function public.inputted_by_name_of(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
           nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
           nullif(trim(p.display_name), ''),
           p.email)
    from profiles p
   where p.id = p_uid
$$;
revoke all on function public.inputted_by_name_of(uuid) from public, anon;

create or replace function public.stamp_inputted_by()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.inputted_by      := auth.uid();
    new.inputted_by_name := case when new.inputted_by is null then null
                                 else public.inputted_by_name_of(new.inputted_by) end;
    new.inputted_at      := now();
  else
    -- An edit never changes who entered it.
    new.inputted_by      := old.inputted_by;
    new.inputted_by_name := old.inputted_by_name;
    new.inputted_at      := old.inputted_at;
  end if;
  return new;
end
$$;

do $$
declare
  t text;
  ctype text;
  tables text[] := array[
    -- Project Control
    'folders', 'projects', 'expenses', 'payroll', 'labor_contracts', 'overhead_expenses',
    'categories', 'boq_documents', 'boq_templates', 'additional_works',
    -- owner registers
    'reimbursements', 'warranty_fund_expenses', 'quotations',
    -- invoices and payments
    'invoices', 'labor_invoices', 'payment_requests', 'expense_inbox',
    -- requests and inventory
    'requests', 'batches', 'inventory',
    -- Project Management
    'construction_projects', 'weekly_bills', 'procurement_items', 'revolving_fund_expenses',
    'revolving_fund_replenishments', 'revolving_fund_requests', 'pm_labor_contracts',
    'pm_categories', 'daily_logs', 'milestones', 'accomplishment_reports', 'walkthroughs'
  ];
begin
  foreach t in array tables loop
    continue when to_regclass('public.' || t) is null;

    execute format('alter table public.%I add column if not exists inputted_by uuid', t);
    execute format('alter table public.%I add column if not exists inputted_by_name text', t);
    execute format('alter table public.%I add column if not exists inputted_at timestamptz', t);

    -- Back-fill from an existing creator id, before the trigger exists (the UPDATE
    -- trigger would otherwise copy the old nulls back).
    execute format('drop trigger if exists trg_inputted_by on public.%I', t);
    select data_type into ctype from information_schema.columns
     where table_schema = 'public' and table_name = t and column_name = 'created_by';
    -- The back-fill is not an edit: the table's own triggers stay quiet for it.
    -- (overhead_petty_sync would void and re-record a petty-cash spend; set_updated_at
    -- would move updated_at; payreq_transition_guard checks a status change.) They
    -- are all enabled before this migration (checked live 22 Dec 2026), so turning
    -- every user trigger back on restores exactly that.
    if ctype in ('uuid', 'text') then
      execute format('alter table public.%I disable trigger user', t);
    end if;
    if ctype = 'uuid' then
      execute format($q$
        update public.%I r
           set inputted_by = r.created_by,
               inputted_by_name = public.inputted_by_name_of(r.created_by),
               inputted_at = r.created_at
         where r.inputted_by is null and r.created_by is not null
           and exists (select 1 from profiles p where p.id = r.created_by)$q$, t);
    elsif ctype = 'text' then
      execute format($q$
        update public.%I r
           set inputted_by = p.id,
               inputted_by_name = public.inputted_by_name_of(p.id),
               inputted_at = r.created_at
          from profiles p
         where r.inputted_by is null and p.id::text = r.created_by$q$, t);
    end if;
    if ctype in ('uuid', 'text') then
      execute format('alter table public.%I enable trigger user', t);
    end if;

    execute format(
      'create trigger trg_inputted_by before insert or update on public.%I
         for each row execute function public.stamp_inputted_by()', t);
  end loop;
end
$$;
