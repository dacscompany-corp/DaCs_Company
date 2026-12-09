# Site Supervisor Daily Report — design

**Date:** 6 Dec 2026 · **Status:** **APPROVED** by the owner, 6 Dec 2026 · **Mockups:**
[`docs/design/site-daily-report/supervisor-phone.html`](../../design/site-daily-report/supervisor-phone.html) (option **A** chosen),
[`docs/design/site-daily-report/president-daily-reports.html`](../../design/site-daily-report/president-daily-reports.html) (approved "looks right").
The mockups are content fragments written for the brainstorm viewer, so its frame styles (`.cards`, `.options`) are missing
when you open them directly. Their own `sr-*` / `dr-*` styles carry the look. All names and numbers in them are made up.

---

## 1. Why

Site supervisors today send little or no reporting. The company, and above all the **president**, needs to know **every
day**, for every site:

- what was **done today** (progress),
- what is **planned for tomorrow**,
- **who will work tomorrow**, and
- what the supervisor **needs from the office** for tomorrow (a pullout permit, a delivery, a client decision…).

The supervisor must also feel **connected and supported**: a need they raise gets a named person in the office and an answer.

Supervisors use **iPhones**, and the WorkMate app is Android-only, so this is a **responsive website that the supervisor adds
to the Home Screen**. The owner wants it **standard, professional and convenient**.

**Success:** Monday to Saturday, every active site has a report (or "No work today") in by 5:00 PM, the president reads all sites in a few minutes, and no need
sits unanswered without anyone's name on it.

## 2. Goals, non-goals, anti-goals

**Goals**
- One report **per site per day**, about **3 minutes** to fill in, mostly by confirming what the system already knows.
- The president sees **all sites at a glance**: sent / late / not sent, **planned vs. done**, problems, tomorrow's crew, needs.
- Every need has a status (**Waiting for someone → Being handled → Done / Can't**) and, once taken, **the name of the person handling it**.

**Non-goals (first version)**
- No money anywhere: no peso, cost, budget or contract value. (The office's money pages are not involved.)
- It does **not** change the BOQ, accomplishment %, Earned, Spent or Profit. Marking work "Done" in a report is the
  supervisor's word, not a BOQ update.
- It does **not** assign work to workers (Work Plan / My Work stays as it is) and does **not** write attendance.
- Clients and partners don't see it.
- A "Materials" or "Tools" need does **not** create a WorkMate Request by itself.

**Anti-goals (a failure even if it works)**
- The supervisor retyping what the system already knows: attendance, yesterday's plan, the site's BOQ items.
- A report that takes much longer than ~3 minutes, so supervisors stop sending it.
- A supervisor seeing office screens, money, or another supervisor's sites.
- A need that quietly disappears without an answer.

## 3. Decisions the owner made (6 Dec 2026, this conversation)

| # | Decision | Owner's answer |
|---|---|---|
| D1 | What account does the supervisor use? | **A new Supervisor role**: sees only the Daily Report and their own sites |
| D2 | Who answers the supervisor's needs? | **A shared office list**: owners and office staff all see every need; whoever takes it presses "I'll handle it" and their name shows |
| D3 | Report layout on the phone | **A. One page, mostly filled in for you** (Today → Tomorrow → Needs on one scrolling page) |
| D4 | President's Daily Reports page and Needs list | **Looks right** as mocked up |
| D5 | How it is built | **A. Inside the office website (`admin.html`)**. See §4 |
| D6 | Which extras are in the first version (§10) | **All four**: reminder, evening summary, reply, print the day. No client view |
| D7 | Which days a report is expected (§6) | **Monday to Saturday, at every site**, with a **"No work today"** button so a holiday or rain-out isn't Late. Attendance `workingDays` is not used |

## 4. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A** ✅ chosen | **Everything inside the office website** (`admin.html`). A Supervisor account signs in on the same page and sees only its own section. | One site, one install, one sign-in, and it reuses the office frame and code. **Cost:** `admin.html` loads **81 script files, about 4.7 MB**, and `service-worker.js` caches none of them (it only handles share intake), so opening it on a weak site signal is slow. The supervisor's screen also lives beside every office screen, so an office change can break it. |
| B | A light page of its own for the supervisor (`site-report.html`), with the president's page inside `admin.html` | Fast on a weak signal and kept apart from office code. **Cost:** one more page to look after. *(Claude's recommendation, not chosen.)* |
| C | Add it to WorkMate and build an iPhone version | Needs a Mac, an Apple developer account and App Store review for every update. Dropped. |

**Why A:** the owner chose it: one website for everyone. **What A asks of the builder** (§12): keep the supervisor's
first screen usable on a slow connection. Measure it before calling the work done.

## 5. Who sees what

| Account | Sees |
|---|---|
| **Supervisor** (new role) | Only the **Site Report** section: Home (today's reports for *their* sites, their needs), the report page, their Needs, their History. Their own sites only. No money, no other section. |
| **Owner accounts** (president included) | **Daily Reports**: Today's reports, Needs, History. Can take and answer needs and reply to a supervisor. |
| **Active office staff** | The same as owners (D2: a shared office list). No money is involved, so nothing is hidden from staff. |
| Workers, team leaders, clients, partners | Nothing. |

**The Supervisor role**
- `profiles.role = 'supervisor'`, a **separate sign-in**. Attendance, Requests, My Work and Tools only count `worker` /
  `teamLeader` accounts (for example `0086`, `0093`, `0066`, `0078`), so turning someone's existing worker account into a
  supervisor would drop them out of all of those. A supervisor who also clocks in as a worker keeps that account exactly as
  it is: the same two-account pattern the owner approved for OJT interns on 3 Dec 2026.
- Live check, 6 Dec 2026: **no account is marked as a supervisor today** (2 team leaders, about 12 workers, 1 staff).
- **Only the main owner** (owner role, `owner_id` null, active; never `allowed_modules`) gives or removes the role and
  chooses each supervisor's sites. Every change is logged append-only, like `wk_set_team_leader` (0111).
- **Giving the role means creating a new account.** *(Claude's call, from the builder check)* The main owner creates it
  through `admin-create-user` with role `supervisor` and **the supervisor's own email address**, so the normal "Forgot
  password" works. Existing accounts are **never converted** (`profiles_guard` stays as it is), and
  `admin-set-worker-password` is untouched.
- **Removing the role means deactivating the account.** Only the main owner can deactivate or reactivate a Supervisor
  account. User Navigator must not let staff do it, and must not offer any role change for one. The append-only log records:
  account created, sites assigned or removed, deactivated, reactivated.
- `admin-create-user` currently lets owner **and staff** create an account with any role except owner. It must refuse
  `supervisor` from anyone but the main owner.
- On `admin.html`: `ADMIN_ROLES` (`js/admin.js:23`) gains `supervisor`. The supervisor branch at sign-in, `_visibleNav()`,
  `switchView` and `_FOCUS_SUBVIEWS` must show **only** the Site Report views and refuse every other view, including ones
  reached by a typed URL or a saved view.
- Server side: every existing office function checks owner/staff (`pr_is_office`, `is_owner`, `is_staff`…), so a
  supervisor is refused there by default. Keep it that way: no existing policy is widened.

## 6. Sites

A **site** is the same thing attendance uses: a `(system, project_id)` pair, where `system = 'pc'` means `folders.id`
(Project Control, main folders only, no Additional Works) and `system = 'pm'` means `construction_projects.id`
(see `attendance_projects_for_worker()`, `docs/DATABASE_SCHEMA.md` § "The picker list"). **Never** compare a
`folders.id` with a `construction_projects.id`.

> **Since 0133 (owner, 9 Dec 2026):** a Project Management project can be a site while it is not Completed or Terminated
> (Pending Agreement, Ready to Start, Active, On Hold), not only while Active. See
> `docs/superpowers/specs/2026-12-09-site-supervision-pm-projects-design.md`.
> Attendance still lists Active Project Management projects only, so such a site shows nobody timed in until it is Active.

- The main owner assigns sites to each supervisor. A supervisor can have several sites, but **a site has at most one
  supervisor at a time.** *(Claude's call, from the builder check)* So a day's report belongs to the site:
  **unique per site + Manila date**. "Sent by" is whoever sent it. If the main owner moves a site to another supervisor
  during the day, the new supervisor can send or edit that day's report, and "edited by" shows their name. A draft still on
  the old supervisor's phone is not carried over.
- **A site expects a report Monday to Saturday (Manila days) while it has a supervisor assigned** (owner's decision D7).
  Sunday expects none. The site's attendance `workingDays` (0065/0072) is **not** used: today 10 of 11 sites are set to
  Monday–Friday there, which would have hidden every missing Saturday report.
- **"No work today"**: on an expected day, the supervisor can send this instead of a report, with a reason (**Holiday ·
  Rain · No crew · Other**, Other needs a note). That day then reads **No work** (not Late, not Sent) everywhere. It follows
  the report's rules: one per site per day, editable until midnight (it can be turned back into a full report), then
  locked. *(Claude's calls, all below:)*
  - The next report's "Work done today" list starts from the **last full report's** Tomorrow plan, skipping No-work days.
  - There is **no company holiday calendar** in the first version: each supervisor presses "No work today" for their site.
  - A supervisor **may** send a report on a Sunday when work happened. It is shown like any other, but a missing Sunday
    report is never Late.
- **Due time: 5:00 PM Manila**, one company setting, changeable by the main owner. *(Claude's call)*

## 7. The supervisor's screens (layout A, D3)

**Home**
- **Today's reports**: one card per site: **Not sent** (with "Due 5:00 PM"), **Sent 3:12 PM**, **Late** or **No work**.
  The start button opens the report. A smaller **"No work today"** link sits under it (§6).
- **My needs from the office**: each open need with its status and, once taken, **who is handling it**
  ("Ana is on it"), plus the office's reply when one is given.
- **+ Ask the office for something**: a need can be raised any time, not only inside a report.
- Tabs: **Today · Needs · History**.

**Today's report: one scrolling page in three parts, with a "Send report" button at the end.**

*① Today*
1. **Work done today.** The list **starts from the last report's "Tomorrow" plan** for this site. Each line is marked
   **Done / Ongoing / Not yet**. **Not yet asks why** (Rain · No materials · Waiting for permit · Client change · No
   workers · Other), with a short note. "+ Add other work done" picks from the site's **BOQ items (read-only)** or takes
   free text.
2. **Photos**: 1 to 6 photos. *(Claude's call: at least one.)*
3. **Workers today, from attendance**: the people who timed in at this site today, shown as "8 timed in ✓ Correct".
   The supervisor can **change** the list (add someone who didn't time in, remove someone). Changes are kept **in the
   report only** and never write attendance.
4. **Problems today**: chips (None · Rain · No materials · Waiting for permit · Client change · Other) plus a note.
5. **Deliveries received, visitors and inspections**: optional short lines.
6. **Safety**: "Any accident or near-miss?" Yes / No. Yes needs a note.

*② Tomorrow*

7. **Work planned**: pick BOQ items or free text. This becomes tomorrow's "Work done today" list.
8. **Who works tomorrow**: tick names from the company's active workers and team leaders. The headcount shows.

*③ Needs*

9. **What I need from the office**: type (**Permit / pullout · Delivery · Materials · Tools / equipment · Manpower ·
   Client decision · Other**), a title, **needed by** (date), a note and an optional photo.

**Saving and sending**
- **Saved on the phone as you type.** A dropped signal or a closed tab loses nothing.
- **Send needs a signal.** If sending fails, the report stays on the phone marked **"Not sent: try again"**, and sending
  is safe to repeat (one report per site per day, so a repeat never makes a second one).
- After sending, the supervisor **can edit until midnight Manila**. The office then sees "edited 4:50 PM". After midnight
  the report is locked.
- A day with no report by midnight stays **Not sent** for good. *(Claude's call: no back-filling yesterday's report.)*

## 8. Needs: how they move

```
Waiting for someone ──"I'll handle it"──▶ Being handled ──▶ Done   (short reply, optional)
        │                                       └────────▶ Can't  (reason required)
        └── supervisor cancels (only while Waiting)
```
- **Any owner or active staff** can take a need. Their **name and the time** show to the supervisor and in the office.
  *(Claude's call: someone else may take over a need that is being handled, and the history keeps both names.)*
- A need **due within a day and still Waiting** gets a **red edge** in the office list.
- Every change is kept append-only: who, when, what. Nothing is deleted.
- **Materials / Tools needs stay needs** in the first version. The office handles them as it does today (for example by
  making a Request). The mockup's caption "would also create a normal Request" is **not** in the first version.
  *(Claude's call: WorkMate Requests are created by worker and team leader accounts only, through `pr_*` functions, so a
  supervisor path needs its own design.)*

## 9. The office's Daily Reports page (D4)

A **new top-level section, "Daily Reports"**, in `admin.html`, in the office v5 look (`split-view.js`: header, tiles,
pill tabs, groups of cards, a pop-up for one item, "What to do now"). The mockup's "Construction › Daily Reports"
breadcrumb was only illustrative, since Construction is "Materials & Orders".

**Who reads it** *(Claude's call, from the builder check; live check 6 Dec 2026)*: the **president uses the main owner
account**, which is the only owner account with every section. The other owner account is focused on Project Management
(`allowed_modules = ["pm"]`), and the one staff account has every section. Daily Reports gets its own module key (for
example `sitereports`): accounts with every section see it, and a focused account sees it only if its `allowed_modules`
includes that key. **OJT staff accounts never see it**, and the `sr_*` functions refuse them too.

- **Header**: "Daily Reports", the date, "‹ Yesterday", "Print the day".
- **Tiles**: Sent · Late / not sent · Needs waiting · Sites with problems · Workers tomorrow.
- **Today's reports** tab: group **Not sent yet** (Late cards with a red edge, the supervisor's name, workers timed in
  today, the time of their last report), then group **Sent**, then a small group **No work today** (site, reason,
  supervisor). Each sent card shows a **planned vs. done bar**, problem tags, needs waiting, and tomorrow's crew size and
  work. On a Sunday, nothing is Late and the page says "No reports expected today".
- **Pop-up (one report)**: who sent it and when (and "edited"), **What to do now** (the one need nobody has taken, with
  **I'll handle it**), Today (planned vs. done with the reasons, photos, problems, workers), Tomorrow (work, crew), Needs
  with their status, and **Reply to the supervisor**.
- **Needs** tab: three columns: **Waiting for someone · Being handled · Done this week**.
- **History** tab: any past date and any site. *(Claude's call: a simple date + site picker showing the same cards.)*
- It must also work on a phone. The v5 pop-up already goes full screen there.

## 10. Extras

**Owner's decision (D6): all four (1–4) are in the first version. 5 is out.**

1. **Reminder to the supervisor** at **4:30 PM** if today's report isn't sent (a push notification). Monday to Saturday
   only, and never for a site marked No work.
2. **Evening summary to the president** around **6:00 PM**: "3 of 4 sites sent, 1 no work, 2 needs waiting" (push, for
   owner accounts that switch it on). Monday to Saturday only.
3. **Reply to the supervisor** on a report. The supervisor sees it on Home.
4. **Print the day**: every site's report for one date on one printable page (browser print / PDF).
5. ~~Show clients a cleaned-up version~~: **not in the first version.**

**Push on iPhone** works **only after the site is added to the Home Screen** (Safari → Share → Add to Home Screen,
iOS 16.4 or later). The page should show a short "Add to Home Screen" guide the first time a supervisor opens it on an
iPhone that hasn't installed it.

**Existing push code to reuse:** `js/push-notify.js` (VAPID subscribe), `push_subscriptions` (0011) and the
**`dacs-notify`** Cloudflare Worker (`cloudflare-worker-notify/`, Web Push via Web Crypto, cron `59 15 * * *` = 11:59 PM
Manila). Two things block plain reuse: `push_subscriptions`'s only policy is owner/staff (`push_subs_admin`), and the table
is shaped for one PM project per row. The builder decides how a supervisor's subscription is stored (§12). The two new
times are new crons on `dacs-notify` (08:30 and 10:00 UTC). Before deploying, check which Cloudflare account the worker
lives on.

## 11. Rules this must keep (from CLAUDE.md)

- **Outside the money model.** Nothing here reads or writes a peso, an expense, a payment, the BOQ % or
  Spent / Earned / Profit. Add a fence to `tests/money-math.test.js` like §AA / §AB: the money functions must not
  mention the new `sr_*` names.
- **Dates are Manila calendar days** built from local parts, never `toISOString().slice(0,10)` without the +8 h offset.
  "Today", "due 5:00 PM", "until midnight" and "Late" are all Manila time, decided **on the server**, not by the phone's
  clock.
- **Sites are `(system, project_id)`**, never a bare id.
- **Every new table has its RLS in the same migration**, and writes go only through `SECURITY DEFINER` functions. Only one
  JS file calls the `sr_*` functions (the same rule as `wr_*` / `mq_*`).
- **New migration number = highest + 1** at build time (0130 today), never edited in the SQL editor.
- **New storage folder** for photos (for example `siteReports/`): a rule in `uploads_can_read` / `uploads_can_write` and an
  entry in `FOLDERS` in `tests/storage-access.test.js`. Supervisors read and write only their own sites' photos. Office
  reads all. Photos open through signed links only.
- **Navigation checklist:** `PRIMARY_NAV`, **`_FOCUS_SUBVIEWS`**, the `*_VIEWS` group in `admin.html` in step with
  `switchView`, `_visibleNav()`, the markup and `<script>` tags, and `docs/ARCHITECTURE.md` §4.
- Docs: `docs/DATABASE_SCHEMA.md` (CRLF: edit as bytes), `docs/ARCHITECTURE.md`, `supabase/migrations/README.md`, and a
  CLAUDE.md line under *Money invariants* stating the report is outside the money model.

## 12. Left to the builder

- **Table shapes.** A likely split: `sr_supervisor_sites`, `sr_reports` (unique per site + Manila date, with the sections
  as columns or `jsonb`), `sr_needs` + `sr_need_events` (append-only), `sr_replies`, `sr_role_events` (append-only). Keep
  the names under the `sr_` prefix.
- **How the supervisor's view is kept small on `admin.html`** (approach A): for example, don't start office-only modules
  for a supervisor, or load the supervisor's code first. The owner chose A knowing it is heavier. The builder's job is to
  make it acceptable, not to switch to B. **Target** *(Claude's call, from the builder check)*: after the first visit, the
  supervisor's Home is ready in **about 5 seconds** on Chrome's slow-4G throttling. Measure the first open and a daily
  open, and report both numbers. **The first version needs a signal to open the page.** What's typed survives on the phone,
  but no app code is cached in the service worker: with no build step and unchanging file names, cached code could go stale
  after a deploy for every office user.
- **How supervisor push subscriptions are stored** (a column on `push_subscriptions` plus an RPC, or a table of their own)
  without widening `push_subs_admin`.
- **Where the BOQ item list comes from** for each system (Project Control folders: the same reading Work Readiness uses,
  `ll_folder_progress`'s rule; Project Management projects: their BOQ, if any). With no BOQ, the list is free text only.
- **Where the draft lives on the phone** (`localStorage` per account + site + date), and clearing it after a confirmed send.
- **The words on screen** follow the mockups: "Today's report", "Not sent", "Sent 4:42 PM", "Late", "Ask the office for
  something", "I'll handle it", "Waiting for someone", "Being handled", "Done", "Can't", "What to do now".
- Tests: Node tests for the pure parts (planned vs. done, Late / Not sent by Manila time, needs status moves) and a
  pglite / SQL suite for the `sr_*` functions and policies (supervisor sees only their sites; staff and owner see all;
  worker, team leader, client and partner see nothing; only the main owner changes the role and the site assignments).
