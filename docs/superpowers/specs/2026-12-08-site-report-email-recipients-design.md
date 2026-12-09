# Site Daily Report email — choose who gets it, sent by Gmail (0132)

**Status:** approved by the owner, 8 Dec 2026 ("i approve"); built 8 Dec. Changes
[2026-12-08-site-report-email-design.md](2026-12-08-site-report-email-design.md) (0131), which
emails every report as a PDF to a fixed inbox through Resend. Nothing has been sent yet: no
supervisor report exists live, and the `sr-report-email` function is not deployed.

## Why

The owner wants to **type the email addresses** that receive the report PDFs, and change them
later without a developer, instead of a fixed dacsapplication@gmail.com. Any address is allowed,
clients included ("anything", 8 Dec).

Resend's free sender only delivers to the address the Resend account was opened with. Reaching any
other address needs a verified company domain, and DAC's has none. So **Gmail sends the reports
instead**: dacsapplication@gmail.com, through a Gmail app password.

## Goals

- **Setup card** on Daily Reports › Supervisors (main owner only, like Due time):

  ```
  ┌ Email copy of every report ──────────────────────┐
  │ Send to:  president@gmail.com              ✕     │
  │           office@gmail.com                 ✕     │
  │           [ type an email…        ] [Add]        │
  │ Each address gets the full report, photos        │
  │ included. No addresses = no emails.              │
  │ Last sent: Thu 10 Dec, 4:52 PM                   │
  │                                    [Save]        │
  └──────────────────────────────────────────────────┘
  ```

  - Up to **5 addresses**.
  - Each is trimmed and lower-cased, and must look like an email. A bad address is refused with
    "Check this email address: …".
  - Duplicates are dropped.
  - Before anything is saved, the card shows **dacsapplication@gmail.com**, which is how 0131
    behaves today.
- **The status line** reads one of:
  - **Last sent** <day, time>
  - **Not sent yet**
  - **Problem:** <short reason> · will try again
  - **Gmail not set up yet** (while the app password is missing)
- **The list is read when each email goes out,** not when the supervisor sent the report.
- **Every address is in Bcc,** so no recipient sees the others (clients will not see the president's
  address). The visible To: is dacsapplication@gmail.com, which therefore always keeps a copy.
- **No addresses = paused.** A report sent while the list is empty is marked "not emailed: no
  address" and is **not** sent later, so filling the list again does not flood anyone with old
  reports.
- **Sender:** "DAC's Site Reports" <dacsapplication@gmail.com>, over Gmail SMTP on port 465.
  Supabase blocks only ports 25 and 587.
  - Secrets: `GMAIL_APP_PASSWORD`, plus optional `GMAIL_USER` (default dacsapplication@gmail.com).
  - `RESEND_API_KEY`, `REPORT_EMAIL_FROM` and `REPORT_EMAIL_TO` go away.
- **Everything else in 0131 stays the same:** subject, PDF, Revised copies, No-work notice, the
  5-minute timer, retries for 14 days, the shared key `REPORT_EMAIL_KEY`, and the preview mode.

## Non-goals

- No different list per site, and no per-address on/off switch.
- No "send a test" button: the status line and the first real report show it works.
- No change to what the PDF contains. Who receives it is the main owner's choice.

## Anti-goals

- The Gmail app password is never stored in the database, never shown on screen, and never sent to a
  browser. It lives only in Supabase's function secrets.
- Reports are never lost. As in 0131, the app stays the record and the email is a copy.
- Nothing touches money (outside the money model, like 0130/0131).

## Approaches (owner picked 1, 8 Dec)

1. **Gmail app password (chosen).** It is free, needs no domain, and can send to any address. The
   limit is about 500 emails a day, and normal use is about 50.
   - Cost: if the app password leaked, it could open that inbox. That is why it lives only in
     function secrets.
   - Gmail has no "send once" key the way Resend does. A crash in the split second after Gmail
     accepts a message, but before it is marked sent, would send that report twice on the retry.
   - That makes a rare duplicate possible, but **never a lost report**. A fixed Message-ID per
     report version lets Gmail fold such a duplicate together.
2. **Resend plus a bought domain.** This gives the most formal sender, and its key can only send.
   Dropped because it needs about ₱700 a year, domain setup and a verification wait.
3. **Google Apps Script on dacsapplication@.** Dropped because free Gmail limits a script to about
   100 recipients a day, and it is one more piece outside the project.

## Built as (builder's map)

- **Migration `0132`:**
  - Adds `sr_settings.email_to text[]`. Null means never saved (use dacsapplication@gmail.com); an
    empty array means paused.
  - `sr_set_email_to(text[])`: main owner only (`sr_main_owner_company()`); validates, de-duplicates
    and saves.
  - `sr_email_settings()`: main owner only. Returns the list, last sent, the newest open problem, and
    whether reports are waiting.
  - The service-role email item also carries the recipient list for its company, read at that
    moment.
  - Grants follow 0130/0131.
- **`supabase/functions/sr-report-email`:**
  - Sends through Gmail SMTP instead of the Resend API.
  - An empty list marks the row "not emailed: no address", distinguishable from sent.
  - A missing `GMAIL_APP_PASSWORD` leaves rows queued, as a missing Resend key does today. The status
    line can then say "Gmail not set up yet".
- **`js/site-report-data.js`** (`setEmailTo`, `emailSettings`) and **`js/daily-reports-admin.js`**
  (the card). Plus the matching cache-buster bump in `admin.html`.
- **Tests:**
  - `tests/site-report.test.js`: the card, validation messages and main-owner-only.
  - `tests/site-report-email.test.js`: Gmail instead of Resend, Bcc, the empty list, no secret in
    code.
  - `supabase/tests/sr_daily_report.pglite.mjs`: 0132's functions and refusals.
  - `tests/money-math.test.js` §AC: 0132 writes no money table.
- **Docs:**
  - `cloudflare-worker-notify/SETUP.md`: Gmail steps replace Resend.
  - The 0131 spec gets a pointer to this one.
  - `DATABASE_SCHEMA.md`, `ARCHITECTURE.md`, the CLAUDE.md Site Daily Reports bullet, and the
    migrations README (next number 0133).

## Left to the builder

- The SMTP library for the Deno Edge Function: `npm:nodemailer` or similar, over TLS on 465. It must
  pass one real send before the work is called done.
- The exact wording of the refusals, within the screen's existing style.

## The owner's one-time steps (after approval and build)

1. On dacsapplication@gmail.com, turn on **2-Step Verification**, then make an **app password**
   (Google Account › Security › App passwords).
2. In Supabase › Edge Functions › Secrets, add `GMAIL_APP_PASSWORD` (the 16 letters) and
   `REPORT_EMAIL_KEY` (a long random string).
3. Sign in to Cloudflare again (`npx wrangler login`, as dacsapplication@) and set the same
   `REPORT_EMAIL_KEY` on the worker.
4. Apply `0132`.
5. Developer deploys the function and the worker.
6. Type the addresses on the card and press Save.
