  -- 0123 — Overhead expenses: several receipt photos per expense.
  --
  -- Asked for on 26 Nov 2026: the overhead forms (Project Control's Overhead tab
  -- and the Overhead page) take more than one receipt photo.
  --
  -- `receipt_images` holds EVERY photo of the entry, in order, as stored-file URLs
  -- (…/object/public/uploads/overheadReceipts/…, signed at the moment of use like
  -- every other upload — 0027). `receipt_url` keeps the FIRST photo, so every older
  -- reader and every row saved before this keeps working unchanged.
  --
  -- Null = no list; the entry's only photo, if any, is `receipt_url`. The web code
  -- writes the list only when an entry has more than one photo (or already had a
  -- list), so a single-photo save never depends on this column.
  --
  -- No storage rule changes: the photos go to `overheadReceipts/`, which 0081
  -- already covers (owner / staff). No new grants: the table-level grants and RLS
  -- policies cover the new column. The petty-cash triggers (0122) are untouched.
  --
  -- OUTSIDE THE MONEY MODEL. A photo never changes Overhead, Spent or Profit.

  set local lock_timeout = '5s';

  alter table public.overhead_expenses
    add column if not exists receipt_images jsonb;

  alter table public.overhead_expenses
    drop constraint if exists overhead_expenses_receipt_images_array;
  alter table public.overhead_expenses
    add constraint overhead_expenses_receipt_images_array
    check (receipt_images is null or jsonb_typeof(receipt_images) = 'array');

  comment on column public.overhead_expenses.receipt_images is
    'Every receipt photo of the entry, in order (stored-file URLs). receipt_url keeps the first. Null = only receipt_url (0123).';
