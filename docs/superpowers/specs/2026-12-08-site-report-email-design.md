# Site Daily Report — problem boxes and the emailed record (0131)

> **Changed by 0132** ([2026-12-08-site-report-email-recipients-design.md](2026-12-08-site-report-email-recipients-design.md)):
> the main owner now chooses who gets the email (up to 5 addresses), and Gmail sends it instead of Resend.

**Status:** approved by the owner in conversation, 8 Dec 2026 ("go now"). Builds on
[2026-12-06-site-supervisor-daily-report-design.md](2026-12-06-site-supervisor-daily-report-design.md) (0130).

## Why

1. **Problems today.** The owner removed **Rain** and **Client change** from the supervisor's
   Problems buttons. When a supervisor picks **No materials**, they must write *which* materials are
   needed; when they pick **Waiting for permit**, they must write *which* permit. The office then
   knows what to act on without calling the site.
2. **The emailed record.** Every report a supervisor sends becomes a formal document emailed to
   dacsapplication@gmail.com, as the company's own record of each day on each site — kept outside
   the app, in the inbox.

## Goals

- Problems buttons: **None · No materials · Waiting for permit · Other**. Picking No materials shows
  a required **Materials needed** box; Waiting for permit shows a required **Permit needed** box
  (300 characters each). Turning the button off drops the box's text.
- Reports sent before the change keep their words (Rain, Client change) everywhere they are shown.
- Every send and every edit is emailed once as a PDF: subject "Site Daily Report — <Site> —
  <Thu 10 Dec 2026>", plus " (No work)" and " (Revised)" when they apply.
- The PDF: letterhead (logo, company name and address from Settings › Invoice defaults);
  Site, Date, Supervisor, Sent (and "after the due time" when late); **1** Work done today (task,
  Done / Ongoing / Not yet, remarks), **2** Crew on site, **3** Problems and safety, **4** Visitors,
  deliveries and inspections, **5** Tomorrow's plan and crew planned, **6** Needs raised (what, type,
  needed by, status), **7** Site photos (up to 6); "Prepared by" (the supervisor) and "Noted by"
  signature lines; a reference number `SDR-<YYYYMMDD>-<version id>` and page numbers on every page.
- An edit sends a new copy marked **REVISED — version N**. "No work today" is a one-page notice with
  the reason and note.
- It arrives within about 5 minutes; a failed email is tried again (4 minutes, doubling to 2 hours,
  for 14 days), so none is lost. A retry never sends a second copy (one Resend idempotency key per
  report version).

## Non-goals

- No email for a day with no report. No email to supervisors, clients or partners.
- The typed materials / permit text is **not** copied into the Needs list (the supervisor still uses
  "Ask the office" for a need with a date). Owner's call on the recommendation, 8 Dec.
- Reports sent before 0131 are not emailed after the fact.
- No change to who can see a report in the app.

## Anti-goals

- The email must never be the only copy, and never change the report: the app stays the source.
- Nothing here may touch money (outside the money model, like 0130).

## Approaches considered

1. **Queue in the database + Edge Function + the existing worker's cron (chosen).** A trigger queues
   each new `sr_report_events` row; the `sr-report-email` Edge Function (service role, 2 s CPU,
   pdf-lib) builds the PDF and sends it through Resend; `dacs-notify` wakes it every 5 minutes.
   Retries and "sent" live in the table, so nothing is lost and nothing is sent twice.
2. **Send from the phone right after a send.** Rejected: a supervisor on weak signal would carry the
   email too, and a closed tab loses it.
3. **Build the PDF in the Cloudflare worker.** Rejected: the free plan's CPU limit is too small for a
   PDF with photos.

Mail provider: **Resend**. With the account registered to dacsapplication@gmail.com, its test sender
(`onboarding@resend.dev`) delivers to that inbox with no domain to verify.

## Built

- `0131_site_report_problem_boxes_email.sql`: `sr_clean_body` (0130's, problems now
  `{tags, note, materials, permit}`, new refusals `MATERIALS_REQUIRED` / `PERMIT_REQUIRED`, old tags
  still accepted); the closed outbox `sr_report_emails` and trigger `sr_report_email_queue_trg`;
  `sr_email_item`, `sr_email_claim`, `sr_email_done`, `sr_email_failed` (service role only).
- `supabase/functions/sr-report-email/` — `index.ts` (shared key `REPORT_EMAIL_KEY`, preview mode,
  3 per run), `doc.mjs` (pure: model, subject, file name, email body, PDF), `letterhead.mjs` (logo).
- `cloudflare-worker-notify/worker.js` — `*/5 * * * *` → `srEmailRun`; `/run?job=email`.
- Phone and office screens: `js/site-report-core.js` (`PROBLEM_TAGS`, `PROBLEM_LABELS`,
  `PROBLEM_BOXES`, `problemsText`), `js/site-report-phone.js`, `js/daily-reports-admin.js`.
- Tests: `tests/site-report.test.js` (C4c–C4e, P1–P5), `tests/site-report-email.test.js`,
  `supabase/tests/sr_daily_report.pglite.mjs` (N1–N7), `supabase/tests/sr_report_email_pdf.mjs`,
  `tests/money-math.test.js` §AC.

## Calls made by the builder (check these)

- Recipient is a function secret (`REPORT_EMAIL_TO`, default dacsapplication@gmail.com).
- Needs in the PDF show their status **as of the email**, not as of the send.
- Photos larger than the page cell are scaled down to fit; a photo that cannot be read prints
  "Photo could not be loaded" and the PDF still goes.
- Text the PDF font cannot draw is cleaned (emoji removed, ₱ written as "PHP"), never a failure.

## Live steps (each needs the owner's go-ahead)

Resend sign-up with dacsapplication@gmail.com and its API key; set `REPORT_EMAIL_KEY` and
`RESEND_API_KEY` on the function and `REPORT_EMAIL_KEY` on the worker; apply 0131; deploy
`sr-report-email --no-verify-jwt`; add the cron and deploy `dacs-notify`. See
`cloudflare-worker-notify/SETUP.md` › Site report emails.
