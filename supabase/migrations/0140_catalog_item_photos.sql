-- ════════════════════════════════════════════════════════════════════
-- 0140 — Item photos on the official list (WorkMate Requests)
-- ════════════════════════════════════════════════════════════════════
--
-- Owner, 19 Dec 2026: the materials on the phone's Requests tab have no
-- pictures. The pictures exist (pr_gallery_photos, 0090: one approved cover
-- per item), but the phone never got them:
--   1. pr_catalog() (0085) did not say which photo belongs to an item;
--   2. a worker could open a gallery photo only for an item with a history
--      entry they may see (0090), so not for an item never asked for.
--
-- This file:
--   1. pr_catalog() returns one more column, cover_path: the item's approved
--      cover in the private bucket item-gallery, or null. Same rows, same
--      order. WorkMate versions before 0.23.0 ignore the new column.
--   2. pr_can_read_gallery_path() also allows the approved COVER of an ACTIVE
--      item of the worker's own company: exactly the photos pr_catalog names.
--
-- Still closed to workers: an item's other photos unless it is in their
-- history (0090, unchanged), retired photos, files never recorded, items
-- switched off, other companies, and every request photo (request-photos).
-- The item's HISTORY (who asked, where, how many) stays as 0090 has it.
--
-- Outside the money model: no peso column, nothing here feeds
-- Spent / Earned / Profit.
--
-- Run after 0090. It does not need 0136-0139. Idempotent: safe to re-run.
-- Test: supabase/tests/catalog_photos.pglite.mjs
-- ════════════════════════════════════════════════════════════════════

begin;

-- A changed result type cannot be replaced in place. Nothing in the database
-- calls pr_catalog(); the phone does, and waits for this transaction.
drop function if exists pr_catalog();

-- The official item list. Workers pick from it, or describe a missing item.
create function pr_catalog()
returns table (id uuid, kind text, name text, spec text, unit text, category text, cover_path text)
language sql stable security definer set search_path = public as $$
  select c.id, c.kind, c.name, c.spec, c.unit, c.category, g.storage_path
    from pr_catalog_items c
    left join pr_gallery_photos g
      on g.catalog_item_id = c.id and g.owner_id = c.owner_id
     and g.is_cover and g.status = 'approved'
   where pr_is_requester() and c.active and c.owner_id = attendance_data_owner()
   order by c.kind, lower(c.name), lower(c.spec)
$$;

revoke all on function pr_catalog() from public, anon;
grant execute on function pr_catalog() to authenticated;

-- A worker may read an APPROVED photo of their own company when it is the
-- cover of an item on the official list, or when the item has at least one
-- history entry they may see (0090). Retired photos and unrecorded uploads
-- are never readable.
create or replace function pr_can_read_gallery_path(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select pr_is_requester() and exists (
    select 1 from pr_gallery_photos g
     where g.storage_path = p_name and g.status = 'approved'
       and g.owner_id = attendance_data_owner()
       and ((g.is_cover and exists (select 1 from pr_catalog_items c
                                     where c.id = g.catalog_item_id and c.owner_id = g.owner_id and c.active))
            or exists (select 1 from pr_history_entries(g.owner_id, auth.uid(), false, g.catalog_item_id))))
$$;

revoke all on function pr_can_read_gallery_path(text) from public, anon;
grant execute on function pr_can_read_gallery_path(text) to authenticated;

commit;

-- PostgREST reads the new column at once.
notify pgrst, 'reload schema';
