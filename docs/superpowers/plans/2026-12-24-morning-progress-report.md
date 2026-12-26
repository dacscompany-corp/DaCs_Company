# Morning Progress Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At 7:00 AM, Monday to Saturday, the owner gets one Gmail with each site's work from the workers' Time Outs,
grouped by trade, with one photo PDF per site.

**Architecture:** The database opens one run per company per sending day and saves a snapshot of every site in it. A new Edge
Function takes one small step per call (one site's PDF, or the email), woken by the existing 5-minute `dacs-notify` timer.
WorkMate adds one question, "Type of work today", for people whose position is not a trade.

**Tech Stack:** Postgres/Supabase (PGlite suites), Deno Edge Function (pdf-lib 1.17.1, nodemailer 10.6.4), Cloudflare Worker,
vanilla JS, Flutter/Dart (sqflite).

**Spec:** `docs/superpowers/specs/2026-12-24-morning-progress-report-design.md` (approved 24 Dec 2026). Read it first. Its
§4 rules are cited here as rule 1 to rule 11.

**Repos:** `WEB` = `C:\Users\John Aerol Tapales\Documents\Dacs Web`; `APP` = `C:\Users\John Aerol Tapales\Documents\Dacs WorkMate`.

## Global Constraints

- **No `git commit`, no `git push`.** The owner commits by hand. Each task ends with its suites green, uncommitted. Never stage,
  revert or reformat other uncommitted work (`CLAUDE.md` and two specs in WEB already have some); add only your own lines.
- **Nothing live.** Migration, deploys, publishing and the switch are Task 8, each with the owner's own yes.
- Both repos are **public**: no real worker, client or project name in code, tests, fixtures or docs.
- Migration: `supabase/migrations/0149_morning_progress_report.sql`, one idempotent file. Check on `origin/main` and live that 0149 is free. (0148 belongs to
  `2026-12-24-quick-report-need-alerts-design.md`, approved the same day and built in another session.) The two do not depend on each other.
- **Another session may be changing WEB at the same time.** Shared files: `cloudflare-worker-notify/worker.js`, `SETUP.md`, `package.json`, `admin.html`,
  `js/attendance-admin.js`, `CLAUDE.md`, `docs/`, the migrations `README.md`. Read a shared file again right before each edit and change only your own lines.
  In Task 4, edit `worker.js` only after that session's own worker step is in, or after the owner says it is not coming.
- New tables `mp_*`: RLS on, no policies, all privileges revoked from `public`, `anon`, `authenticated`. New functions:
  `security definer`, `set search_path = public, pg_temp`, execute revoked from `public`, `anon`, `authenticated`, then granted only
  as listed. Errors: `raise exception '<CODE>' using errcode = 'P0001'`.
- **A Time Out is never refused because of the type of work.** Old 14-argument calls keep working.
- All days and hours are Manila (`Asia/Manila`). Sending days are Monday to Saturday, 7:00 AM.
- No peso sign or money word in the email, the PDF or the new code. No location. No photo from a Time Out without extra work photos.
- Types of work, in this order: `carpentry` Carpentry, `electrical` Electrical, `ceiling` Ceiling, `painting` Painting, `tiling` Tiling,
  `masonry` Masonry, `plumbing` Plumbing, `other` Other.
- General positions (asked in the app): blank, `Helper`, `Laborer`, `Worker`, `Team Leader`; compared without letter case, after removing a
  bracket at the end.
- `sr-report-email` and its queue are not changed. Existing report emails and alerts must run even when this feature fails.
- WorkMate `0.25.0+1042`, set in Task 6. No pub, Kotlin or AGP upgrade. Release APK under 50 MB.

## Decisions this plan makes (where the spec left the how open)

| # | Decision | Reason |
|---|---|---|
| P1 | The site data is **saved when the run opens**, not read again for each step | Every PDF and the email agree, even if a record changes at 7:03 |
| P2 | A site whose PDF fails 4 times (about 30 minutes) no longer holds the email. The email says "The PDF for this site could not be made" | One broken photo set must not stop the whole report |
| P3 | Turning the switch on at 10:00 AM sends nothing that day; the first email is the next sending morning | No surprise email in the middle of the day |
| P4 | At most 6 steps per timer run | The worker's free plan allows 50 requests per run, shared with the alerts |
| P5 | One PDF holds photos up to 15 MB; past that it says how many more are in Dacs Web | About 80 photos on one site, more than the crew can take today; keeps every email under Gmail's limit |
| P6 | A site where people timed in but nobody timed out is listed in the email with no PDF | There is nothing to put in a PDF |

## Review Focus

1. **A project deleted after the Time Out** (no id left): the work still appears under its saved name (Task 2, test R1).
2. **Two sites with the same name** (one in each project system): two PDFs with different file names (Task 3, test D6).
3. **Notes with emoji, line breaks, `<` or a 60-letter word:** the PDF is made and the email shows the words safely (Task 3, test D5).
4. **The switch turned off, or the list emptied, between opening and sending:** nothing is sent (Task 2, test R2).
5. **A worker whose position changed after the Time Out:** the report uses the position saved with that Time Out (Task 2, test R3).

## File Structure

| File | Responsibility |
|---|---|
| WEB `supabase/migrations/0149_morning_progress_report.sql` | Type of work on a Time Out; trade headings; report tables and functions |
| WEB `supabase/tests/morning_report.pglite.mjs` | All database tests for 0149 |
| WEB `tests/fixtures/work-type-positions.json` | Positions and their expected heading, shared with the app by copy |
| WEB `supabase/functions/progress-report-email/doc.mjs` | Pure: subject, email words, file names, PDF drawing |
| WEB `supabase/functions/progress-report-email/index.ts` | One step per call: claim, build or send, mark |
| WEB `supabase/tests/progress_report_pdf.mjs`, `tests/progress-report-email.test.js` | PDF and mail tests; words and source fences |
| WEB `cloudflare-worker-notify/worker.js` | `mpRun`: up to 6 steps every 5 minutes |
| WEB `js/morning-report-admin.js` | The office card |
| APP `lib/attendance/domain/work_type.dart` | Types, and who is asked |

---

### Task 1: Type of work in the database

**Files:**
- Create: `WEB/supabase/migrations/0149_morning_progress_report.sql` (part 1), `WEB/supabase/tests/morning_report.pglite.mjs`, `WEB/tests/fixtures/work-type-positions.json`
- Modify: `WEB/supabase/tests/weekly_reports.pglite.mjs` (add `--with-0149`, built like `--with-0129`), `WEB/package.json` (`test:sql`)

**Interfaces — Produces:**
- `attendance_records.timeout_work_type text`, with a check for the eight codes or null
- `attendance_time_out(…the 14 live arguments…, p_work_type text default null) returns attendance_records`
- `att_position_is_general(p text) returns boolean`; `att_work_heading(p_position text, p_work_type text) returns text`
- `att_week_report(date)`: every record also has `timeout_work_type`

- [ ] **Step 1: Write the fixture.** An array of `{position, general, heading}`; `heading` is with no type chosen:

```json
[
  {"position": null, "general": true, "heading": "Other"},
  {"position": "  ", "general": true, "heading": "Other"},
  {"position": "Helper", "general": true, "heading": "Helper"},
  {"position": "helper (Team A)", "general": true, "heading": "Helper"},
  {"position": "Laborer", "general": true, "heading": "Laborer"},
  {"position": "Worker", "general": true, "heading": "Worker"},
  {"position": "Team Leader", "general": true, "heading": "Team Leader"},
  {"position": "Electrical Works", "general": false, "heading": "Electrical"},
  {"position": "Electrician", "general": false, "heading": "Electrical"},
  {"position": "Mason", "general": false, "heading": "Masonry"},
  {"position": "Tiling Works", "general": false, "heading": "Tiling"},
  {"position": "Painting Works", "general": false, "heading": "Painting"},
  {"position": "Carpentry Works", "general": false, "heading": "Carpentry"},
  {"position": "Ceiling Installer", "general": false, "heading": "Ceiling"},
  {"position": "Plumber", "general": false, "heading": "Plumbing"},
  {"position": "Helper - Electrical", "general": false, "heading": "Electrical"},
  {"position": "Welder", "general": false, "heading": "Welder"}
]
```

- [ ] **Step 2: Write the failing tests** in `morning_report.pglite.mjs`. Reuse the setup style of `attendance_work_photos.pglite.mjs`, but
  lift `attendance_time_out` and `att_week_report` from **0129** (the live bodies). Tests:
  - T1 every fixture row: `att_position_is_general` and `att_work_heading(position, null)` match.
  - T2 `att_work_heading('Helper', 'ceiling')` = `'Ceiling'`; `att_work_heading('Mason', 'painting')` = `'Painting'`; `att_work_heading('Helper', 'nonsense')` = `'Helper'`.
  - T3 exactly one `attendance_time_out` exists, with 15 arguments; `authenticated` can run it, `anon` cannot.
  - T4 a named 14-argument call (no `p_work_type`) records as before, and `timeout_work_type` is null.
  - T5 `p_work_type => 'ceiling'` is saved; `' Ceiling '` is saved as `ceiling`; `'nonsense'` and `''` are saved as null, and the Time Out is `complete`.
  - T6 the same event sent again with another type returns the first saved row, type unchanged.
  - T7 a Time Out at an Office ignores the type (null).
- [ ] **Step 3:** Run `node supabase/tests/morning_report.pglite.mjs` → FAIL (0149 not found).
- [ ] **Step 4: Write part 1 of 0149.** `attendance_time_out`: copy 0129's body, and change only the new argument (last) and one
  `timeout_work_type = …` line in the update. Drop the 14-argument signature first, in the same transaction, then
  `revoke all … from public, anon; grant execute … to authenticated`. `att_week_report`: copy 0129's body and add one key. Trade words, first match wins:
  `carpent`, `electric`, `ceiling`, `paint`, `\mtil(e|es|ing)`, `mason`, `plumb`. No match → a general position is written as in the Global Constraints (`helper` → `Helper`), any other keeps `att_position_trade(position)`, and an empty one is `Other`. Headings that differ only in letter case are one group.
- [ ] **Step 5:** Run it → PASS. Run `node supabase/tests/weekly_reports.pglite.mjs --with-0149` and
  `node supabase/tests/attendance_work_photos.pglite.mjs` → PASS. Add the two new commands to `test:sql`.

### Task 2: The report run in the database

**Files:** Modify `0149_morning_progress_report.sql` (part 2) and `morning_report.pglite.mjs`.

**Interfaces — Consumes:** Task 1's `att_work_heading`, `att_position_is_general`; `ll_folder_progress(uuid)` (0113), `sr_main_owner_company()` (0130), `sr_email_runs` (0132).

**Produces:**
- Tables: `mp_settings(owner_id pk, is_on, email_to text[], turned_on_at, updated_by, updated_at)`;
  `mp_runs(id, owner_id, report_day, from_at, to_at, status 'building'|'sent'|'failed', snapshot jsonb, parts_sent, attempts, last_try_at, last_error, created_at, sent_at, files_removed_at, unique (owner_id, report_day))`;
  `mp_run_sites(run_id, seq, needs_pdf, pdf_path, pdf_name, pdf_bytes, built_at, attempts, last_try_at, last_error, pk (run_id, seq))`
- Private storage bucket `mp-reports`, PDF only, no policies
- Main owner (`authenticated`): `mp_setup() returns jsonb` = `{on, to, saved, last_sent_at, problem, gmail_ready}`; `mp_save(p_on boolean, p_emails text[]) returns jsonb` = `{ok, on, to}`
- Service role only: `mp_open(p_at timestamptz default now()) returns int` (runs opened); `mp_claim(p_at timestamptz default now()) returns jsonb` (a step or null);
  `mp_site_done(p_run bigint, p_seq int, p_path text, p_name text, p_bytes bigint)`; `mp_site_failed(p_run bigint, p_seq int, p_error text)`; `mp_sent(p_run bigint, p_part int, p_parts int)`; `mp_failed(p_run bigint, p_error text)`;
  `mp_old_files(p_at timestamptz default now()) returns jsonb` = `[{run_id, paths}]`; `mp_files_removed(p_run bigint)`
- **The step shapes, used by Tasks 3 and 4:**

```
Site  = { seq, system, project_id, name, same_name_no: 1, days: ['2026-12-23'], finished: { pct: 45, saved: '2026-12-20' } | null,
          workers: 4, photos: 14,
          trades: [{ heading: 'Ceiling', people: [{ name, position: 'Helper' | null, note, photos: [path], late: false, work_date }] }],
          no_time_out: [{ name, work_date }] }
Run   = { run_id, day, from_day, to_day, company: { name, address, phone, email }, sites: [Site], no_work: [name] }
Step  = { kind: 'site', run: Run without sites and no_work, site: Site }
      | { kind: 'email', run: Run, to: [address], part, parts, files: [{ seq, name, path, bytes }], failed: [seq] }
```

**Rules the implementer must follow**
- **Window:** `timeout_received_at > from_at and <= to_at`, `status = 'complete'`, not an Office. `to_at` = 7:00:00 AM on `report_day`.
  `from_at` = the later of (a) `to_at` of the last **sent** run, and (b) 7:00 AM on the sending day before the first sending time at or after
  `turned_on_at`. `turned_on_at` changes only when the switch goes from off to on.
- `mp_open` opens a run only on a sending day, at or after 7:00 AM, when the switch is on, there is an address, `to_at >= turned_on_at`, and no
  run exists for that day. First it marks as `failed` every `building` run for which it is already 6:45 AM on the next sending day.
- **Days covered:** from the Manila day of `from_at` to the day before `report_day`. `late` = `work_date` before the first day covered.
- **No Time Out:** `status in ('working', 'abandoned')`, `work_date` in the days covered, grouped by the Time In project.
- **`same_name_no`** is 1, or 2, 3… for a later site in the run with the same name (letter case ignored).
- **A site** is `(system, id)`, or `(system, lower(saved name))` when the id is gone. Sites are in name order. Trades are in the Global Constraints
  order, then other trades A to Z, then `Other`, then general positions. People are in name order. `position` is filled only when the position is general and a type was chosen.
- **`no_work`:** running sites with no Time Out and no "No Time Out": main Project Control folders not completed, and active Project Management projects;
  not hidden in `attendance_project_config`. Same name rules as `attendance_projects_for_admin` (0072).
- **`finished`:** Project Control only, `trunc(ll_folder_progress(id) * 100, 1)`, with the Manila day of `updated_at` of the same BOQ
  `ll_folder_progress` picks. Null when it returns null.
- **`mp_claim`:** `for update skip locked`; only runs that are `building`, with the switch on and an address **now**. A site step first; the
  `email` step when every site is built or has 4 tries and its last try is over 10 minutes old. Taking a step adds 1 to `attempts` and sets
  `last_try_at`; it can be taken again after 4 minutes, doubled each time, at most 2 hours. Parts: files in `seq` order, a new part when the total would pass 18,000,000 bytes.
- `mp_sent` sets `parts_sent`; at the last part, `status = 'sent'`, also when the run was marked `failed` while the email was going out.
- `mp_save` checks addresses exactly as `sr_set_email_to` (`BAD_EMAIL`, `TOO_MANY_EMAILS`); on with no address → `EMAIL_NEEDED`. Never saved: `{on: false, to: ['dacsapplication@gmail.com'], saved: false}`.

- [ ] **Step 1: Write the failing tests.** Fixed times, Manila; Thursday is 24 Dec 2026.
  - W1 Thu 6:59 AM opens nothing; 7:00 opens one run; a second call opens nothing; Sunday opens nothing.
  - W2 a Time Out received Wed 7:00:00 AM is **not** in Thursday's run; Wed 7:00:01 and Thu 7:00:00 are; Thu 7:00:01 is in Friday's.
  - W3 Monday's run covers Saturday and Sunday (`from_day` Sat, `to_day` Sun).
  - W4 turned on Thu 10:00 AM: nothing Thursday; Friday's run starts Thu 7:00 AM.
  - W5 Thursday's run fails: Friday's run starts Wed 7:00 AM and has both days' work, each Time Out once.
  - W6 off for two weeks, then on: the first run starts one sending day before it.
  - W7 saving a new address while on does not change `turned_on_at`.
  - S1 the snapshot equals the `Run` shape for: an Electrical worker, a Helper with `ceiling`, a Helper with none, a Welder, one late, one open record, one closed by the office.
  - S2 a Time Out with no extra photos has `photos: []` and its note. An Office record is in no list.
  - S3 a hidden or completed site with no work is not in `no_work`; the same site with work is in `sites`.
  - S4 `finished`: a BOQ gives the percent and day; no BOQ gives null; a Project Management site gives null.
  - C1 with 2 sites: claims give site, site, then null until both are done, then `email` with both files.
  - C2 a site that failed 4 times: 10 minutes later the `email` step has it in `failed`.
  - C3 two files of 10,000,000 bytes: parts 1 and 2; the status is `sent` only after part 2; a failed part 2 does not send part 1 again.
  - C4 no site with work: the first claim is the `email` step.
  - C5 6:45 AM next sending day: the run becomes `failed`; a late `mp_sent` still makes it `sent`.
  - A1 `mp_save` / `mp_setup`: main owner only (`MAIN_OWNER_ONLY` for other owners, staff, workers); each address error; the never-saved answer.
  - A2 `authenticated` cannot read any `mp_*` table or run a service-role function.
  - R1 the project was deleted: the work is under its saved name. R2 the switch is off, or the list is empty, after opening: `mp_claim` returns null.
    R3 the profile's position changed: the record's `worker_position` is used.
- [ ] **Step 2:** Run → the new tests FAIL.
- [ ] **Step 3:** Write part 2 of 0149. Company details: the same `invoiceDefaults` lookup as `sr_email_item` (0132).
- [ ] **Step 4:** Run → all PASS. Apply 0149 twice in the test → no error, no change.

### Task 3: The PDF and the email words

**Files:** Create `WEB/supabase/functions/progress-report-email/doc.mjs`, `WEB/supabase/tests/progress_report_pdf.mjs`, `WEB/tests/progress-report-email.test.js`; modify `WEB/package.json` (`test`, `test:sql`).

**Interfaces — Consumes:** the `Run`, `Site` and `Step` shapes (Task 2); from `../sr-report-email/doc.mjs`: `winAnsi`, `dayLong`, `dayShort`, `mailError`; `LETTERHEAD_JPG_B64` from its `letterhead.mjs`. Import them; do not edit those files.

**Produces:**
- `summarySubject(run) → string`, `summaryText(run, failed) → string`, `summaryHtml(run, failed) → string`
- `siteFileName(run, site) → string`
- `renderSitePdf(run, site, PDFLib, { letterhead, photos }) → Promise<Uint8Array>`; `photos` is a `Map<path, Uint8Array | null>`
- `runMail(step, gmailUser, attachments) → nodemailer options`
- `const PDF_PHOTO_BYTES = 15_000_000`

- [ ] **Step 1: Write the failing tests.**
  - D1 subject: `Morning Progress Report, Thu 24 Dec 2026: 2 sites, 5 workers`; one of each → `1 site, 1 worker`; no work → `Morning Progress Report, Thu 24 Dec 2026: no work recorded`. In two parts, ` (1 of 2)` is added.
    Sites counted are those with at least one Time Out; workers are different people who timed out.
  - D2 the text body equals the spec's §3 example for the same data, including `Finished (BOQ): not recorded`, `(late, from Tue 22 Dec)`, `No Time Out: …` and `NO WORK RECORDED: …`.
  - D3 a site in `failed` shows `The PDF for this site could not be made.`
  - D4 in the email a note longer than 300 characters is cut with `…`; the PDF has all of it.
  - D5 a note with emoji, line breaks, `<b>` and a 60-letter word: the HTML is escaped, the PDF is made, nothing is thrown.
  - D6 `siteFileName`: `Site-A-2026-12-24.pdf`; a site with `same_name_no: 2` gives `Site-A-2-2026-12-24.pdf`.
  - D7 `runMail`: To is the sender, the addresses are in Bcc once each, and the Message-ID is the same for the same run and part.
  - F1 PDF with 0 photos, and with 1 unreadable photo (`Photo could not be loaded`).
  - F2 36 photos of 380 KB: every photo is there, numbered 1 to 36, three across; page numbers on each page; `process.cpuUsage` under 1,000 ms.
  - F3 photos past `PDF_PHOTO_BYTES` are left out, with `N more photos are in Dacs Web, Attendance, Weekly reports.`
  - F4 the PDF has, in order: site, days covered, workers and photos, `Finished (BOQ)`, each trade with names and full notes, `No Time Out`. A helper's name has `(Helper)` after it; late work has its day.
  - F5 no peso sign and no money word in `doc.mjs`, `index.ts` or any output (copy the fence in `tests/site-report-email.test.js` D3).
- [ ] **Step 2:** Run both files → FAIL.
- [ ] **Step 3:** Write `doc.mjs`. Page size, margins, colors and header follow `renderPdf` in `sr-report-email/doc.mjs`; the title is `PROGRESS REPORT`. A trade heading never ends a page alone, and a photo is never split.
  **If F2 is over 1,000 ms,** stop and split a site's photos into PDFs of 18 (`needs_pdf` rows per half) before going on.
- [ ] **Step 4:** Run → PASS. Run `node supabase/tests/progress_report_pdf.mjs <scratch folder>` and look at each PDF by eye.

### Task 4: The sender and the timer

**Files:** Create `WEB/supabase/functions/progress-report-email/index.ts`; modify `WEB/cloudflare-worker-notify/worker.js`, `WEB/cloudflare-worker-notify/SETUP.md`, `WEB/tests/progress-report-email.test.js`, `WEB/tests/site-report-email.test.js` (its D2 fence names the 5-minute line).

**Interfaces — Consumes:** Task 2's service-role functions, Task 3's exports.
**Produces:** `POST /functions/v1/progress-report-email` → `{ ok, did: 'site' | 'email' | 'nothing' | 'skipped', more: boolean }`; `export { mpRun }` in `worker.js`.

- [ ] **Step 1: Write the failing tests.**
  - E1 (source fences, as D1 in `site-report-email.test.js`): the shared key is checked before any server call; without `GMAIL_APP_PASSWORD` it answers `skipped` and claims nothing; nodemailer is loaded on demand at exactly `10.6.4`; the SMTP timeouts are the same; no secret is logged.
  - E2 one call = one step: `mp_open`, then one `mp_claim`. A `site` step reads the photos from `attendance`, writes `<run_id>/<seq>.pdf` to `mp-reports`, then `mp_site_done`. An `email` step sends, then `mp_sent`. Any error → `mp_site_failed` or `mp_failed` with `mailError(e)`.
  - E3 when there is no step, it removes the files `mp_old_files` lists (sent or failed over 14 days ago), then `mp_files_removed`.
  - M1 `mpRun` with a fake `fetch`: stops at `more: false`; never calls more than 6 times; stops at the first error.
  - M2 the 5-minute line runs `srEmailRun`, `alRun` and `mpRun`, each through `logged`; if `mpRun` throws, the other two still finish. `/run?job=progress` runs it by hand.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Write both. **Step 4:** Run → PASS, and `node tests/site-report-email.test.js`, `node tests/site-report-push.test.js`, `node tests/phone-alerts-web.test.js` → PASS.
- [ ] **Step 5:** `SETUP.md`: a "Morning progress report (0149)" section with the deploy command (`--no-verify-jwt`), no new timer, no new secret, and the hand test.

### Task 5: The office card and the type of work on screen

**Files:** Create `WEB/js/morning-report-admin.js`, `WEB/tests/morning-report-admin.test.js`; modify `WEB/js/weekly-report-admin.js`, `WEB/js/weekly-report-data.js`, `WEB/js/weekly-report-print.js`, `WEB/js/attendance-admin.js`, `WEB/css/weekly-report.css`, `WEB/admin.html` (script tag and new `?v=` for each changed file), `WEB/tests/weekly-report.test.js`, `WEB/package.json`.

**Interfaces — Consumes:** `mp_setup`, `mp_save`; `SiteReportCore.addEmails`, `EMAIL_MAX`, `ERRORS`; `timeout_work_type`.
**Produces:** `window.MorningReport = { mount(el), statusLine(setup, nowMs) }`; `wrWorkLabel(position, workType) → string` in `weekly-report-data.js`.

- [ ] **Step 1: Write the failing tests.**
  - K1 `wrWorkLabel('Helper (Team A)', 'ceiling')` = `Helper · Ceiling`; `('Mason', null)` = `Mason`; `('', 'other')` = `Other`; `('', null)` = `—`.
  - K2 `statusLine`: `Last sent: Thu 24 Dec, 7:06 AM`; `Not sent yet`; `Gmail not set up yet`; `Problem: <reason> · will try again`.
  - K3 the card shows the spec's §6 words: `Morning progress report`, `Every morning at 7:00, Monday-Saturday`, `Each address gets worker names and site photos.`
  - K4 the card is hidden on `MAIN_OWNER_ONLY` and when 0149 is not live (`PGRST202`); any other error shows inside the card only, and the reports below still work.
  - K5 Save sends `mp_save` with the switch and the list; an address still typed in the box is added first; on with no address shows `Add an email address first.`
- [ ] **Step 2:** Run → FAIL. **Step 3:** Write it. The card sits above the list in Weekly reports. Switch and address rows reuse the look of the Site Daily Report email card. Attendance detail, Weekly reports and the project print use `wrWorkLabel`.
- [ ] **Step 4:** Run → PASS, and `node tests/weekly-report.test.js`, `node tests/weekly-report-print.test.js`, `node tests/attendance.test.js` → PASS.
- [ ] **Step 5:** Open it in the browser at 1280 and 390 px wide with test data: off, on, five addresses, a problem. Nothing is cut or overlapping.

### Task 6: The question in WorkMate

**Files:** Create `APP/lib/attendance/domain/work_type.dart`, `APP/test/attendance/domain/work_type_test.dart`, `APP/test/fixtures/work_type_positions.json` (an exact copy of Task 1's fixture); modify `time_flow_controller.dart`, `time_flow_screen.dart`, `submission_request.dart`, `attendance_db.dart`, `attendance_remote.dart`, `lib/ui/home_shell.dart`, `pubspec.yaml`, and their tests.

**Interfaces — Produces:**
- `enum WorkType { carpentry, electrical, ceiling, painting, tiling, masonry, plumbing, other }` with `String get wire`, `String get label`, `static WorkType? of(String?)`
- `bool positionIsGeneral(String? position)`
- `TimeFlowController({…, String? position})`: `bool get asksWorkType`, `WorkType? get workType`, `void selectWorkType(WorkType)`, `bool get describeReady`
- `SubmissionRequest.workType` and `PendingSubmission.workType` (`String?`, column `work_type`); queue database version 3

- [ ] **Step 1: Write the failing tests.**
  - `positionIsGeneral` matches `general` for every fixture row.
  - `asksWorkType` is true only for a Time Out, a general position, and a project that is not an Office.
  - `describeReady`: a Helper with a 15-character note and no type → false; with a type → true. A Mason with the note → true. Time In → as today.
  - Nothing is selected at the start; a second tap on another type replaces it; going back to the photos keeps it.
  - The submitted request has `workType: 'ceiling'` for the Helper, and null for the Mason and for Time In.
  - `rpcParams` has `p_work_type` only when there is one; without one, the arguments equal today's.
  - The queue: a type survives save and read; a **version 2** database with a waiting Time Out upgrades to 3, still reads, and has no type; a fresh install has the column.
  - Screen: the Helper sees `TYPE OF WORK TODAY` and the eight choices above `What did you do today?`; the Mason and Time In do not. SUBMIT is off until one is chosen. The confirmation shows `Type of work  Ceiling`.
  - Screen at 360 dp wide with letters ×1.3: no overflow, and SUBMIT can be reached.
- [ ] **Step 2:** Run `flutter test test/attendance` → the new ones FAIL.
- [ ] **Step 3:** Write it. Choices use `_NoteChip` in a `Wrap`. `home_shell.dart` passes `widget.worker.position`. When SUBMIT is off because no type is chosen, a line under the choices says `Tap one`.
- [ ] **Step 4:** Run `flutter test` → all PASS; `dart analyze` → no issues. Set the version to `0.25.0+1042`.

### Task 7: Docs, full checks, review

- [ ] **Step 1:** WEB `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md`, `supabase/migrations/README.md` (0149, not live): your own lines only. `tests/money-math.test.js`: a new section that 0149 and `progress-report-email` write no money table (same slicing as the 0131 section).
- [ ] **Step 2:** Full runs: WEB `npm test` and `npm run test:sql`; APP `flutter test`, `dart analyze`, a release build under 50 MB. Write down real counts and any suite that did not run.
- [ ] **Step 3:** One end-to-end run on PGlite: seed 2 sites, 5 workers, 1 late, 1 open record → `mp_open` → build both PDFs → make the email with nodemailer's stream transport, not sent. Read the email and PDFs by eye against the spec's §3.
- [ ] **Step 4:** A fresh reviewer reads both diffs against the spec. Fix what is serious, then run the suites again.

### Task 8: Going live (one yes from the owner for each step)

- [ ] **Step 1:** First finish WorkMate 0.24.0: the office alert test, the phone test (W-0007, then W-0005), then publish 1041.
- [ ] **Step 2:** Yes → apply 0149 (rehearse in a transaction that is rolled back; then compare function bodies, grants and row counts). Check that a normal Time Out on the published app still works.
- [ ] **Step 3:** Yes → deploy `progress-report-email --no-verify-jwt`. No key and a wrong key → 401.
- [ ] **Step 4:** Yes → deploy `dacs-notify`. If 0148's worker step is in the file, 0148 must be live first. Watch one 5-minute run: report emails and alerts still answer 200.
- [ ] **Step 5:** The owner commits and pushes Dacs Web (give the exact commands), then checks the card.
- [ ] **Step 6:** The owner shows every running site to workers, and turns the card on with **their own address only**. One test worker does a real Time In and Time Out with 3 photos.
- [ ] **Step 7:** Next sending morning: the email arrives by 7:15 with the right site, trade, note and photos; the card says `Last sent`. Read the function's real CPU time in the logs.
- [ ] **Step 8:** Yes → phone test of 0.25.0 with a Helper account (online, then in airplane mode), then publish 1042 (higher than the newest live release).
- [ ] **Step 9:** After one good week, the owner adds the other addresses.
