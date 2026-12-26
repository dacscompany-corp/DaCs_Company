# Quick Site Report and Need Alerts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A site supervisor sends the daily report with fewer taps, and needs and their answers reach people as alerts.

**Architecture:** The quick report lives in the phone's draft: pure functions in `site-report-core.js` keep Tomorrow's
plan in step with today's work, and the server only adds the last crew to what it already returns. Alerts join 0147's
one queue (`al_queue`): the office part goes out with the existing office alerts, the supervisors' part through one new
claim function and one more step in the existing 5-minute worker run.

**Tech Stack:** Vanilla JS (no build step), Postgres/Supabase (PGlite suites), Cloudflare Worker, Web Push.

**Spec:** `docs/superpowers/specs/2026-12-24-quick-report-need-alerts-design.md` (approved 24 Dec 2026). Its codes are
used here: S4, V1 to V4, and the numbered rules of §4 and §5.

**Execution:** native, in this session (owner's approval, 24 Dec 2026).

## Global Constraints

- **No `git commit`, no `git push`.** The owner commits by hand. Leave other uncommitted work alone.
- **Nothing live.** Applying 0148, deploying `dacs-notify` and pushing the web code each need the owner's own yes.
- Never `npm run build`. Never `toISOString().slice(0,10)` for a day. Phone code is plain ES2017 (no `?.`, no `??`).
- Migration `0148_site_need_alerts.sql`, idempotent. Every function: `security definer`,
  `set search_path = public, pg_temp`, execute revoked from `public`, `anon`, `authenticated`; the claim is granted to
  `service_role` only. The alert code only **reads** `sr_*` tables.
- No site or client name and no peso amount in an alert. Outside the money model (§AC of `money-math.test.js`).
- In the browser only `js/site-report-data.js` calls `sr_*`, only `js/phone-alerts.js` calls `al_*`.
- Alerts: 7:00 to 19:00 Monday to Saturday, Manila (`al_send_at`, `al_send_until`).
- `docs/DATABASE_SCHEMA.md` has CRLF line ends; keep them.

## Decisions this plan makes

| # | Decision | Reason |
|---|---|---|
| P1 | A work line gets a local id (`lid`), its plan line carries `from: lid` and `why`. A plan line changed by hand gets `own: true`: no label, never touched again, but it still counts as that work's line, so a second tap adds nothing | §4 rules 1 to 4. `toBody` already drops extra keys |
| P2 | Editing a sent report links plan lines to unfinished work lines with the same text | The link is not saved in the report; without this, Done would stop clearing the plan once a report was sent |
| P3 | S4 wanted **today** reads "Site need for today", tomorrow "Site need for tomorrow" | The design's one title would say "tomorrow" for something wanted today, for example a need raised at night and sent at 7 AM. Reported to the owner |
| P4 | Several answers waiting for one supervisor make one alert, "2 answers from the office" | §5 rule 3 |
| P5 | When a site moves before an answer went out, the new supervisor gets it; one already sent is not sent again | "Whoever has the site now", without repeats |
| P6 | Someone switched off or an intern is also dropped from the crew when a draft or a sent report opens | The server refuses the whole report over that name, and no button shows it |

## Review Focus

1. **A work line marked Ongoing before anything is typed in it:** the plan line appears once and follows the typing. → Task 1
2. **A ticked worker is switched off between the morning draft and the evening send:** the report still goes. → Task 2
3. **An alert is tapped while a report, or a reply in the office pop-up, is half typed:** nothing is lost. → Task 5
4. **A need is answered at 8 PM and the site changes hands before 7 AM:** only the new supervisor is told. → Task 3
5. **The alert database step fails or is not there yet:** the report email, the workers' alerts and the office's alerts
   still go out. → Task 4

---

### Task 1: The plan follows the work (pure half)

**Files:** Modify `js/site-report-core.js`; Test `tests/site-report.test.js` (new section R)

**Interfaces — produces** (on `SiteReportCore`; `d` is the draft, changed in place; `text`/`boqId` as typed):
- `setWorkState(d, i, state)`, `rewordWork(d, i, text, boqId) -> bool (plan changed)`, `removeWork(d, i)`
- `editPlan(d, i, text, boqId) -> bool (it became the supervisor's own)`, `planWhy(p) -> '' | 'still ongoing' | 'not yet done'`
- `newDraft(start)` also reads `start.last_crew` and sets `crewFrom` (a day key, or null)
- `keepKnownCrew(d, start)`: drops crew ids that are not in `start.crew_choices`
- (the crew line, "4 workers · same as Tue 23 Dec", is drawn by the phone screen, which has the day labels)

- [ ] **Step 1: failing tests** `R1`–`R9`, one per rule: tap adds with the label; Not yet → label changes, no second line;
  Done and delete remove; reword follows; hand-edited line is never touched and never doubled; `✕` stays out until the
  next tap; same text (any case or spacing) not added twice; 40 lines stay 40; blank line then typing (Review Focus 1);
  `toBody(d).plan` holds only `{text, boq_item_id}`; a sent report relinks (P2); crew from `last_crew`, its label, and
  the label after a change; a report with a body keeps its own crew.
- [ ] **Step 2:** `node tests/site-report.test.js` → the new tests fail with "is not a function".
- [ ] **Step 3:** implement. Text compare: trimmed, lower case, runs of spaces as one.
- [ ] **Step 4:** the suite passes.

### Task 2: The phone screen

**Files:** Modify `js/site-report-phone.js`, `css/site-report.css`, `admin.html` (version tags); Test
`tests/site-report.test.js` (section S, on the `fPhone` sandbox)

**Interfaces — produces:** `window.SiteReportPhone.openTab(tab: 'needs' | 'today')`

- [ ] **Step 1: failing tests:** a tap on Ongoing shows the plan line with "still ongoing" and reaches the sent body; the
  crew row says "same as", shows the ticked people first, `+ Add` (`data-act="crew-more"`) shows the rest; no last crew →
  everyone shown, no `+ Add`; an unticked person stays on screen; a draft holding someone no longer in `crew_choices`
  sends without them (Review Focus 2); the switch reads "Alerts on this phone" with "The 4:30 PM reminder and the
  office's answers"; `openTab('needs')` from Home shows Needs with fresh data, keeps a half-typed Ask form, and with a
  report open changes nothing on screen (Review Focus 3).
- [ ] **Step 2:** they fail.
- [ ] **Step 3:** implement. While a work line is typed only the plan card is repainted (`[data-sr-plan]`), never the
  whole page: a full redraw closes the keyboard or swallows the next tap.
- [ ] **Step 4:** bump the version tags in `admin.html` and the ones the test pins; the suite passes.

### Task 3: Migration 0148

**Files:** Create `supabase/migrations/0148_site_need_alerts.sql`; Modify `supabase/tests/al_base.mjs` (sr_ tables and
helpers lifted from 0130, two supervisors), `supabase/tests/al_alerts.pglite.mjs` (0148 applied twice after 0147, section
D), `supabase/tests/sr_daily_report.pglite.mjs` (0148's `sr_report_start_at`)

**Interfaces — produces:**
- `sr_report_start_at(...)` also returns `last_crew` (uuid array, the crew of the report `plan_from` names, only people
  `crew_choices` would list)
- `al_queue`: audience `supervisor`; sources `need` (`sr_need_events.id`), `reply` (`sr_replies.id`); kinds S4, V1–V4;
  targets `need:<id>`, `reply:<id>`
- `al_supervisor_claim(p_limit int default 5, p_now timestamptz default now()) returns jsonb`, `service_role` only:
  `[{ids, subs: [{id, endpoint, p256dh, auth}], payload: {title, body, url, view, tag}}]`
- Views: S4 `dailyReports`; V1–V3 and several `siteNeeds`; V4 `siteToday`; url `/admin.html?alview=<view>`

- [ ] **Step 1: failing tests** D1–D12: S4 words, today / tomorrow / later; three needs → "3 site needs", mixed →
  "1 new request, 2 site needs"; taken, cancelled → dropped; an OJT office account and the person's own action → none;
  V1 to V4 words and links; taken and finished before sending → only V2; reply cut at 160 characters; several → one;
  before the switch, paused, quiet hours, a day late → none or later; site moved (Review Focus 4, P5); a dead run comes
  back after 10 minutes; type labels equal `SiteReportCore.NEED_TYPES`; grants. All 48 tests of 0147 stay green on the
  new functions. In `sr_daily_report`: last crew skips a No-work day, someone switched off and an intern.
- [ ] **Step 2:** they fail.
- [ ] **Step 3:** write 0148: `al_collect`, `al_office_drop_reason`, `al_office_claim` and `sr_report_start_at` restated
  from the live text (checked equal to the repo by md5, 24 Dec) with only the additions.
- [ ] **Step 4:** both suites pass.

### Task 4: The sender

**Files:** Modify `cloudflare-worker-notify/worker.js`, `SETUP.md`; Test `tests/phone-alerts-web.test.js` (section A)

**Interfaces — consumes** Task 3's claim. **Produces** `alSupervisorRun(env)`; `alRun` answers `{news, office, supervisors}`.

- [ ] **Step 1: failing tests:** each supervisor phone gets one push, `al_done` / `al_failed` answered; 404 / 410 deletes
  the `sr_push_subscriptions` row; the three steps never stop each other (Review Focus 5); still four crons.
- [ ] **Step 2:** they fail. **Step 3:** one shared send loop for both claims. **Step 4:** the suite passes, and
  `tests/site-report-push.test.js` with it.

### Task 5: Switches and alert links in the office

**Files:** Modify `js/phone-alerts.js`, `js/daily-reports-admin.js`, `admin.html` (tags); Test
`tests/phone-alerts-web.test.js` (B, C), `tests/site-report.test.js` (G)

**Interfaces — produces:** `DailyReportsAdmin.openNeeds()`, `DailyReportsAdmin.mayLeave() -> bool` (asks when a
need's answer or the email list is half typed)

- [ ] **Step 1: failing tests:** `alertView` accepts `dailyReports`, `siteNeeds`, `siteToday`; a supervisor's alert opens
  the phone tab, never an office page, and the other way round; `dailyReports` opens on Needs; a typed reply or need
  answer is asked about first (Review Focus 3); the header shows "Alert this device" on every tab, and nothing without
  `phone-alerts.js`; the hint ends "or a supervisor asks for something".
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** both suites pass.

### Task 6: Docs, all tests, a look at the screens

- [ ] `docs/DATABASE_SCHEMA.md`, `supabase/migrations/README.md` (0148 **not applied**), `docs/ARCHITECTURE.md`,
  `CLAUDE.md` (Site Daily Reports lines), the design's status and P3.
- [ ] `npm test`, the SQL suites that load a changed file, `node --check` on each changed file.
- [ ] The phone page and the Daily Reports header in a browser on sample data, at phone and desktop width.

**Live, later, each with the owner's own yes:** 0148 → `dacs-notify` → web code, then the check in §6 of the design.
