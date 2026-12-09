# Site Report Email — Recipients + Gmail (0132) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The main owner types up to 5 addresses on Daily Reports › Supervisors, and every Site
Daily Report PDF goes to them through Gmail (dacsapplication@gmail.com) instead of Resend.

**Architecture:**
- Migration 0132 stores the list on `sr_settings`. The email item carries the list as it is at send
  time.
- `sr_email_claim` marks a row "not emailed: no address" while the list is empty.
- A one-row `sr_email_runs` table records whether the function last ran with Gmail set up.
- The Edge Function swaps the Resend `fetch` for nodemailer over smtp.gmail.com:465. The office
  card reads and saves the list through two main-owner functions.

**Tech Stack:**
- Postgres (Supabase) and PGlite tests.
- Deno Edge Function with `npm:nodemailer` (pin one exact 6.x version, checked with
  `npm view nodemailer version`).
- Vanilla JS, no build step.

**Spec:** `docs/superpowers/specs/2026-12-08-site-report-email-recipients-design.md` (approved
8 Dec 2026). It builds on `docs/superpowers/specs/2026-12-08-site-report-email-design.md` (0131).

## Global Constraints

- **Git and builds:** never `git commit`/`push`/`add`/`stash`/`checkout`/`reset`/`restore`, because
  the owner commits by hand. Never `npm run build`. The "Commit" steps below are skipped: list the
  changed files instead.
- **Migrations:** the next migration is **0132**. Make it idempotent (re-runnable, and the PGlite
  test applies it twice). Don't edit 0130 or 0131.
- **Security:** follow the 0130/0131 pattern.
  - Use `security definer set search_path = public, pg_temp`.
  - Revoke from `public, anon, authenticated`.
  - Service-role functions get `grant execute … to service_role` only.
  - New tables have RLS on, no policies, and `revoke all`.
- **Who can do what:** only the main owner reads or changes the list (`sr_main_owner_company()`,
  refusal `MAIN_OWNER_ONLY`). Only `js/site-report-data.js` calls `sr_*` from a browser.
  - Only the Edge Function calls `sr_email_seen`, `sr_email_claim`, `sr_email_done`,
    `sr_email_failed` and `sr_email_item`.
  - The office functions must **not** start with `sr_email_`.
- **List rules:** default list `['dacsapplication@gmail.com']` until saved. Up to **5** addresses.
  An empty array means paused.
- **Address rule:** trim, then lower-case, then match `^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$`, at
  most 254 characters. The same rule applies in SQL and JS.
- **Words:**
  - Card title "Email copy of every report".
  - Card note "Each address gets the full report, photos included. No addresses = no emails."
  - Client refusal for a bad address: "Check this email address: <address>".
  - Server sentences: `BAD_EMAIL` "Check this email address.", `TOO_MANY_EMAILS` "Up to 5 email
    addresses."
- **Status line**, the first that applies:
  1. "Gmail not set up yet" while the run marker is missing or not ready.
  2. "Paused: no addresses"
  3. "Problem: <reason> · will try again" while something is waiting.
  4. "Problem: the email timer last ran <Thu 10 Dec, 4:52 PM>" when the last run is over 30 minutes
     old.
  5. "Last sent: <Thu 10 Dec, 4:52 PM>"
  6. "Not sent yet"
- **Sending:**
  - From `"DAC's Site Reports" <GMAIL_USER>`; To `GMAIL_USER`; Bcc the list without `GMAIL_USER`.
  - Message-ID `<sr-report-<event_id>@dacs-site-reports>`.
  - Secrets: `GMAIL_APP_PASSWORD` (spaces removed before use) and `GMAIL_USER` (default
    `dacsapplication@gmail.com`).
  - `RESEND_API_KEY`, `REPORT_EMAIL_TO` and `REPORT_EMAIL_FROM` are gone from the code.
- **Unchanged from 0131:** subject, PDF, retry timing, `PER_RUN = 3`, the `REPORT_EMAIL_KEY` check
  first, preview mode, and the worker.
- **Money:** outside the money model. No money table and no peso.
- **Tests:** `npm test` exits 1 today only on the owner's materials-quotation E3/E5. Any other
  failure is ours.

## Review Focus

1. **The owner types an address and presses Save without pressing Add.** The typed address is
   saved too, never silently dropped. Test G13 is in Task 3.
2. **The owner pastes several addresses at once** ("A@x.com, b@y.com"), or uses capitals and spaces.
   They split into separate lower-cased addresses, and duplicates are dropped. Test K2 is in Task 3.
3. **The owner removes every address and saves.** A confirm explains that reports sent meanwhile
   are not emailed later. Cancel saves nothing. Test G13 is in Task 3.
4. **The list changes while emails are waiting.** Waiting reports go to the new list. Test O3 is in
   Task 1.
5. **Gmail refuses the app password, or the owner pasted it with Google's spaces.** Spaces are
   stripped. A refusal shows "Gmail refused the app password", and the report is retried, never
   lost. Tests C8 and D1 are in Task 2.

---

### Task 1: Migration 0132 and its server tests

**Files:**
- Create: `supabase/migrations/0132_site_report_email_recipients.sql`
- Modify: `supabase/tests/sr_daily_report.pglite.mjs` (load `M132`; new section **O** after N)
- Modify: `js/site-report-core.js` (`ERRORS.BAD_EMAIL`, `ERRORS.TOO_MANY_EMAILS`)
- Modify: `tests/site-report.test.js` (C8b reads 0132 too)
- Modify: `tests/money-math.test.js` §AC (new test "0132 writes no money table", shaped like the 0131 one)

**Interfaces — Produces:**
- `sr_settings.email_to text[]`: null means never saved.
- `sr_report_emails.skipped_at timestamptz`.
  - Recreate the index `sr_report_emails_open` with `where sent_at is null and skipped_at is null`.
- Table `sr_email_runs (id int primary key default 1 check (id = 1), last_run_at timestamptz not null, ready boolean not null)`.
- `sr_email_to(p_owner uuid) returns text[]`: internal; granted to nobody.
  - No row, or null → `array['dacsapplication@gmail.com']`; otherwise the stored array.
- `sr_set_email_to(p_emails text[]) returns jsonb`, granted to authenticated:
  - Returns `{ok:true, to:text[]}`.
  - Raises `MAIN_OWNER_ONLY`, `BAD_EMAIL` (for null, an empty element, a bad address or more than
    254 characters) and `TOO_MANY_EMAILS` (more than 5 after de-duplication).
  - Trims, lower-cases and de-duplicates, keeping the first one's order.
  - Upserts only `email_to`, `updated_by` and `updated_at`.
- `sr_get_email_setup() returns jsonb`, granted to authenticated, main owner only. Returns:

  ```
  { to: text[], saved: bool, default_to: 'dacsapplication@gmail.com',
    last_sent_at, problem: text|null, waiting: int, last_run_at, ready: bool|null }
  ```

  - `waiting` counts open rows (not sent, not skipped, queued in the last 14 days).
  - `problem` is the `last_error` of the most recently tried open row, or null.
- `sr_email_seen(p_ready boolean) returns jsonb`: service_role only; upserts the single
  `sr_email_runs` row.
- `sr_email_item(bigint)` is 0131's body plus the key `'to', to_jsonb(sr_email_to(v_r.owner_id))`.
- `sr_email_claim(int)` is 0131's, plus:
  - it skips rows with `skipped_at` set;
  - a claimed row whose item `to` is empty gets
    `skipped_at = now(), last_error = 'not emailed: no address'` and is left out of the result.
- Ends with `notify pgrst, 'reload schema'`.

- [ ] **Step 1: Write section O in `sr_daily_report.pglite.mjs`**
  - Apply `M132` twice.
  - Reuse N's helpers (`svc`, `outbox`, `sN`, `refused`).
  - Tests:
    - **O1:** before any save, `sr_get_email_setup()` as the main owner →
      `to = ['dacsapplication@gmail.com']`, `saved = false`. A claimed item's `to` is the same.
    - **O2:** `sr_set_email_to(array['  Boss@X.com ','boss@x.com','b@y.ph'])` →
      `to = ['boss@x.com','b@y.ph']`.
      - Refused cases: `array['nope']` → `BAD_EMAIL`; `array['a@b.co\nBcc: c@d.co']` → `BAD_EMAIL`;
        six distinct → `TOO_MANY_EMAILS`; null → `BAD_EMAIL`.
      - A non-main-owner office account → `MAIN_OWNER_ONLY`.
      - `array[]::text[]` is accepted (paused).
      - The due time is unchanged by any of these.
    - **O3:** send a report, then change the list, then claim → the item's `to` is the new list.
    - **O4:** with the list empty, send a report and claim → the result is `[]`; the row has
      `skipped_at` set and `last_error = 'not emailed: no address'`.
      - Saving a list again and claiming again → `[]`, so the skipped row is never sent.
    - **O5:** `sr_get_email_setup()`:
      - after `sr_email_done` it shows `last_sent_at`;
      - after `sr_email_failed(…,'Gmail refused the app password')` on a waiting row it shows
        `problem` and `waiting >= 1`;
      - after `sr_email_seen(false)` it shows `ready = false` and `last_run_at` set.
    - **O6:** `sr_email_runs` has RLS on, no policy and no grants.
      - `sr_email_seen` and `sr_email_to` are not executable by anon or authenticated.
      - `sr_email_seen` is executable by service_role.
      - `sr_set_email_to` and `sr_get_email_setup` are executable by authenticated.
- [ ] **Step 2: Run the database tests**
  - Run: `cd supabase/tests && node sr_daily_report.pglite.mjs`
  - Expected: O1–O6 FAIL (0132 is missing); A–N still pass.
- [ ] **Step 3: Write `0132_site_report_email_recipients.sql` to the Interfaces above.** Copy 0131's
  `sr_email_item` and `sr_email_claim` bodies verbatim and change only what is listed.
- [ ] **Step 4: Add the two `ERRORS` sentences** in `js/site-report-core.js`. In C8b, add 0132 to the
  concatenated SQL. Add the §AC test for 0132.
- [ ] **Step 5: Run the tests**
  - Run: `cd supabase/tests && node sr_daily_report.pglite.mjs`, then from the repo root
    `node tests/site-report.test.js && node tests/money-math.test.js`
  - Expected: all pass, including O1–O6 and C8b.

### Task 2: Edge Function sends through Gmail

**Files:**
- Modify: `supabase/functions/sr-report-email/doc.mjs` (new `mailOptionsOf`, `mailError`)
- Modify: `supabase/functions/sr-report-email/index.ts`
- Modify: `tests/site-report-email.test.js` (C7, C8; D1, D3 and D4 updated)
- Modify: `cloudflare-worker-notify/SETUP.md` (Gmail steps replace Resend)

**Interfaces:**
- Consumes: claimed items now carry `to: string[]` (Task 1), and `sr_email_seen(p_ready)`.
- Produces:
  - `mailOptionsOf(m, to, user, bytes)` returns:

    ```
    { from: '"DAC\'s Site Reports" <' + user + '>', to: user,
      bcc: string[],            // the list lower-cased, de-duplicated, without user
      subject: subjectOf(m), text: emailText(m), html: emailHtml(m),
      messageId: '<sr-report-' + m.eventId + '@dacs-site-reports>',
      attachments: [{ filename: fileNameOf(m), content: bytes, contentType: 'application/pdf' }] }
    ```

  - `mailError(e)` returns a string:
    - `e.code === 'EAUTH'` or `e.responseCode === 535` → `'Gmail refused the app password'`;
    - `e.code` in `ECONNECTION`, `ETIMEDOUT`, `ESOCKET` or `EDNS` → `'Could not reach Gmail'`;
    - otherwise the message, first 200 characters, or `'unknown error'`.

- [ ] **Step 1: Write the tests** in `tests/site-report-email.test.js`:
  - **C7** `mailOptionsOf(D.buildModel(item()), ['A@x.com','dacsapplication@gmail.com','a@x.com'], 'dacsapplication@gmail.com', bytes)`:
    - `to === 'dacsapplication@gmail.com'`;
    - `bcc` equals `['a@x.com']`;
    - `messageId === '<sr-report-42@dacs-site-reports>'`;
    - the attachment filename equals `D.fileNameOf(m)`, and its contentType is `'application/pdf'`.
  - **C8** `mailError`: `{code:'EAUTH'}` and `{responseCode:535}` → refused; `{code:'ETIMEDOUT'}` →
    `'Could not reach Gmail'`; `new Error('x'.repeat(300))` → 200 characters; `{}` →
    `'unknown error'`.
  - **D1** (rewritten). In the source:
    - no `api.resend.com`, `RESEND_API_KEY`, `REPORT_EMAIL_TO` or `REPORT_EMAIL_FROM`;
    - the import matches `/from "npm:nodemailer@6\.\d+\.\d+"/`;
    - `host: "smtp.gmail.com"`, `port: 465` and `secure: true`;
    - `GMAIL_APP_PASSWORD` is read with `.replace(/\s+/g, "")`;
    - `if (!GMAIL_PASS)` comes before `admin.rpc("sr_email_claim"`;
    - `sr_email_seen` is called in both branches;
    - the key check is still first, and preview still returns before the claim;
    - `mailOptionsOf(` and `mailError(` are used;
    - no secret is logged.
  - **D3:** add 0132 to the scanned source.
  - **D4:** also require the new design doc and `0132` in the migrations README.
- [ ] **Step 2: Run** `node tests/site-report-email.test.js`
  - Expected: C7, C8, D1 and D4 FAIL.
- [ ] **Step 3: Implement `mailOptionsOf` and `mailError`** in `doc.mjs` (pure, no imports).
- [ ] **Step 4: Rework `index.ts`:**
  - Env: `GMAIL_USER` and `GMAIL_PASS`.
  - With no password: `sr_email_seen(false)`, then return `{ ok:true, skipped:"GMAIL_APP_PASSWORD not set", sent:0, failed:0 }`
    without claiming.
  - Otherwise: `sr_email_seen(true)`, one transport per run, closed in `finally`.
  - For each item: `sendMail(mailOptionsOf(model, item.to, GMAIL_USER, bytes))`, then
    `sr_email_done(id, info.messageId)`. On error: `sr_email_failed(id, mailError(e))`.
  - Rewrite the header comment, keeping the deploy line and the three files.
- [ ] **Step 5: Update SETUP.md › Site report emails.** Replace the Resend steps with the spec's
  "owner's one-time steps", and the secret names with `GMAIL_APP_PASSWORD` and the optional
  `GMAIL_USER`.
- [ ] **Step 6: Run** `node tests/site-report-email.test.js && node supabase/tests/sr_report_email_pdf.mjs`
  - Expected: all pass.

### Task 3: The office card

**Files:**
- Modify: `js/site-report-core.js` (`EMAIL_MAX`, `EMAIL_DEFAULT`, `emailOk`, `splitEmails`, `addEmails`, `mailStatus`; export them)
- Modify: `js/site-report-data.js` (`emailSetup()`, `setEmailTo(list)`)
- Modify: `js/daily-reports-admin.js` (the card in `paintSup`, its loader, and its actions)
- Modify: `css/site-report.css` (only if the card needs a rule: rows with ✕)
- Modify: `admin.html` (cache-buster bump for each changed JS/CSS)
- Test: `tests/site-report.test.js`

**Interfaces:**
- Consumes: `sr_get_email_setup()` and `sr_set_email_to(p_emails)` (Task 1).
- Produces:
  - `emailOk(s)` returns a boolean.
  - `splitEmails(text)` returns `string[]`: split on `/[\s,;]+/`, lower-cased, empties dropped.
  - `addEmails(list, text)` returns `{ list: string[], bad: string|null, tooMany: boolean }`. It
    stops at the first bad address and leaves `list` unchanged on bad or too many.
  - `mailStatus(setup, nowIso)` returns the exact status line from Global Constraints. The time
    reads like "Thu 10 Dec, 4:52 PM" in Manila time, using core's existing date and time helpers.
  - `SiteReportData.emailSetup()` → `call('sr_get_email_setup')`.
  - `SiteReportData.setEmailTo(list)` → `call('sr_set_email_to', { p_emails: list })`.

- [ ] **Step 1: Write the tests** in `tests/site-report.test.js`:
  - **Data:** `run('emailSetup', [], 'sr_get_email_setup', {})` and
    `run('setEmailTo', [['a@x.ph']], 'sr_set_email_to', { p_emails: ['a@x.ph'] })`.
  - **K1** `emailOk`:
    - true: `'a@x.ph'`, `'first.last+tag@sub.domain.com'`;
    - false: `'nope'`, `'a@b'`, `'a b@c.com'`, `'a@b.co\nx'`, `'x'.repeat(250) + '@a.com'`.
  - **K2** `addEmails(['boss@x.com'], ' A@x.com, boss@x.com; b@y.ph ')` → list
    `['boss@x.com','a@x.com','b@y.ph']`.
    - `addEmails([], 'ok@x.ph bad')` → `bad === 'bad'` and the list is unchanged.
    - Adding to 5 → `tooMany`.
  - **K3** `mailStatus`, one case for each of the six lines in order of precedence. Include the
    30-minute boundary: 29 minutes reads "Last sent: …", 31 minutes reads "Problem: the email timer
    last ran …".
  - **G11:** the Supervisors tab shows the card.
    - It shows the title and note, each address with a remove button, the add box and button, Save,
      and the status line.
    - Addresses are escaped.
    - The `gPage` stand-in gains `emailSetup` and `setEmailTo` stubs, driven by
      `opts.mailSetup` and `opts.mailRefused`.
  - **G12:**
    - Add with `'bad'` → the card shows "Check this email address: bad" and no call is made.
    - Add with a valid address → it is drawn.
    - ✕ removes it.
  - **G13:**
    - Typing `'new@x.ph'` in the box without Add, then Save → `setEmailTo` is called with the list
      including `'new@x.ph'`.
    - Removing all, then Save → `confirm` is asked; cancel → no `setEmailTo`; OK →
      `setEmailTo([])`.
  - **G14:** `emailSetup` throwing a generic error keeps the Supervisors tab and the due-time card,
    and shows the error inside the email card only.
- [ ] **Step 2: Run** `node tests/site-report.test.js`
  - Expected: the new tests FAIL.
- [ ] **Step 3: Implement the core helpers and the data calls.**
- [ ] **Step 4: Implement the card.**
  - `loadSup` also loads `emailSetup()` into `S.mail`, with errors kept in `S.mailErr`.
  - The draft list lives in `S.mailDraft`.
  - Inputs: `data-dr-f="mail.add"` (Enter acts like Add).
  - Actions: `mail-add`, `mail-remove` (`data-i`) and `mail-save`, saved through `write('mail', …)`.
  - On success: toast "Email list saved." and reload the setup.
  - The empty-list confirm reads: "Stop emailing reports? Reports sent while the list is empty are
    not emailed later."
- [ ] **Step 5: Bump the cache-busters** in `admin.html` for every changed file.
- [ ] **Step 6: Run** `node tests/site-report.test.js && node --check js/daily-reports-admin.js js/site-report-core.js js/site-report-data.js`
  - Expected: all pass.

### Task 4: Docs and the full run

**Files:**
- Modify: `docs/DATABASE_SCHEMA.md` (a "### 0132" subsection: column, table, functions)
- Modify: `docs/ARCHITECTURE.md` (the Daily Reports and sr-report-email rows say Gmail and the card)
- Modify: `CLAUDE.md`, the Site Daily Reports bullet:
  - **0131 emails** every send and edit as a PDF;
  - **0132:** to the addresses the main owner sets (`sr_set_email_to`), through Gmail.
- Modify: `supabase/migrations/README.md`:
  - 0131 is live and verified (8 Dec);
  - a 0132 entry marked "NOT applied yet";
  - the next number is 0133.
- Modify: `docs/superpowers/specs/2026-12-08-site-report-email-design.md` (a pointer line at the top: recipients and provider changed by the 0132 design)

- [ ] **Step 1: Make the doc edits.**
- [ ] **Step 2: Run** `npm test` and `npm run test:sql` (from `supabase/tests`, as package.json says).
  - Expected: every suite passes except the owner's known materials-quotation E3/E5.
- [ ] **Step 3: List the changed files** for the owner's commit. Don't commit.
