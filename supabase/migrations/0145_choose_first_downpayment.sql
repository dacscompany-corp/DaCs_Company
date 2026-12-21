-- 0145 — The owner chooses which downpayment is "the Downpayment".
--
-- Spec: docs/superpowers/specs/2026-12-20-partial-downpayments-design.md (owner, 20 Dec 2026:
--       "make it swap, the Downpayment is the 50,000 and the Partial Downpayment is the 185,000").
--
-- 0144 names downpayments by billing month, then by which was added first. Two in one month can be
-- the wrong way round, and created_at must not be edited to fix it: 0096's funding order reads it to
-- decide which billing of a month a purchase is charged to.
--
--   projects.downpayment_first_at   when the owner chose this one as the Downpayment. Null = never.
--                                   The newest choice in a project wins; the rest stay in date order.
--   bar_period_name                 0144's, reading that choice. The same rule as pfNumberDownpayments
--                                   in js/project-finance.js.
--
-- OUTSIDE THE MONEY MODEL: a name only. No amount, cost, funding order or issued receipt changes.
-- Run after 0144.

set local lock_timeout = '5s';

alter table projects add column if not exists downpayment_first_at timestamptz;
comment on column projects.downpayment_first_at is
  'When the owner chose this downpayment as the project''s Downpayment (0145). Newest wins. A name only: never a funding order.';

create or replace function bar_period_name(p_period uuid) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when n.partial_no > 0
              then regexp_replace(l.label, '^Downpayment', 'Partial Downpayment ' || n.partial_no)
              else l.label end
    from projects p
   cross join lateral (select bar_period_label(p.funding_type, p.billing_number, p.month, p.year) as label) l
    left join lateral (
      select x.partial_no from (
        -- The chosen one first, then the rest in date order.
        select c.id, row_number() over (order by (c.chosen is not null and c.choice_no = 1) desc, c.y, c.m, c.added, c.id) - 1 as partial_no
          from (select d.*, row_number() over (order by d.chosen desc nulls last, d.y, d.m, d.added, d.id) as choice_no
                  from (select q.id, coalesce(q.year, 0) as y, coalesce(pur_month_no(q.month), 0) as m,
                               -- Milliseconds: what the browser keeps of a time, so both put a tie in the same order.
                               coalesce(date_trunc('milliseconds', q.created_at), 'infinity') as added,
                               date_trunc('milliseconds', q.downpayment_first_at) as chosen
                          from projects q
                         where p.funding_type = 'downpayment' and q.funding_type = 'downpayment'
                           and q.folder_id = p.folder_id and q.owner_id = p.owner_id) d) c) x
       where x.id = p.id) n on true
   where p.id = p_period;
$$;

revoke all on function bar_period_name(uuid) from public, anon, authenticated;
