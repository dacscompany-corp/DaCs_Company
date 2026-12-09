  -- 0128 — Overhead receipt photos: only stored-file URLs of the uploads bucket.
  --
  -- Security review, 3 Dec 2026. `overhead_expenses.receipt_url` and every element
  -- of `receipt_images` (0123) end up in an href, an <img src> or the receipt
  -- viewer on the owner's screen. RLS (`overhead_rw`, can_access) lets staff write
  -- any text there through the API, so a `javascript:` link or a value with a quote
  -- in it could run script in the owner's browser. The web code now drops anything
  -- that is not this project's `…/object/public/uploads/overheadReceipts/<file>`
  -- (overhead-module.js `_ovhdSafeReceiptUrl`, used by both overhead screens); this
  -- makes the database refuse such a value in the first place.
  --
  -- The host is checked as any `<ref>.supabase.co`, so the file replays on another
  -- project; the web code checks the exact project. The file name is a single path
  -- segment: letters, digits, `.`, `_`, `-`, starting with a letter or digit (what
  -- both upload paths write: `<uid>_<ms>_<i>.<ext>`).
  --
  -- Checked before writing this: all 237 live values (233 receipt_url, 4 list
  -- items) already match, and no list holds a non-string. Empty receipt_url ('')
  -- stays allowed: it is what a save with no photo writes.
  --
  -- No data change, no new grant, no RLS change. OUTSIDE THE MONEY MODEL.

  set local lock_timeout = '5s';

  alter table public.overhead_expenses
    drop constraint if exists overhead_expenses_receipt_url_storage;
  alter table public.overhead_expenses
    add constraint overhead_expenses_receipt_url_storage
    check (
      receipt_url is null or receipt_url = ''
      or receipt_url ~ '^https://[a-z0-9-]+[.]supabase[.]co/storage/v1/object/public/uploads/overheadReceipts/[A-Za-z0-9][A-Za-z0-9._-]*$'
    );

  -- Every element must be a string of the same shape (0123 already makes the
  -- column itself null or an array).
  alter table public.overhead_expenses
    drop constraint if exists overhead_expenses_receipt_images_storage;
  alter table public.overhead_expenses
    add constraint overhead_expenses_receipt_images_storage
    check (
      receipt_images is null
      or jsonb_typeof(receipt_images) <> 'array'
      or not jsonb_path_exists(receipt_images,
        '$[*] ? (@.type() != "string" || !(@ like_regex "^https://[a-z0-9-]+[.]supabase[.]co/storage/v1/object/public/uploads/overheadReceipts/[A-Za-z0-9][A-Za-z0-9._-]*$"))')
    );
