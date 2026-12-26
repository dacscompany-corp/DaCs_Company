# Morning Progress Report by Gmail — design

**Date:** 24 Dec 2026 · **Status:** **APPROVED** by the owner, 24 Dec 2026 ("Approve"). Nothing is built yet.
**Repos:** `Dacs Web` (database, email sender, office card) and `Dacs WorkMate` (one new question at Time Out).

This repo is public, so this document names no worker, client or project.

---

## 1. Why

The owner wants to know every morning **what was done on each site**, without opening Dacs Web. In the owner's words:
"important is progress report ofcourse", and "every worker has a designated works like electrician, carpentry, ceiling …
so the progress report picture submit in the time out is will be my images in progress report".

Time Out in WorkMate already asks for 3 to 6 photos of the work and a note of 15 or more characters (0119). It is saved
with the project and the worker's position. Weekly reports (0120, 0121) already group these by project, but only for
someone who opens the page. This feature **sends** them.

**Success:** at about 7:00 AM, Monday to Saturday, one email tells the owner what each site did, with photos, and which
sites or workers sent nothing.

## 2. Decisions the owner made (24 Dec 2026)

| # | Decision |
|---|---|
| D1 | The report is about **progress** first. |
| D2 | The pictures are the **work photos from Time Out**. No separate report from a supervisor. |
| D3 | Work is grouped by the worker's **trade**. |
| D4 | **Helpers choose** their type of work at Time Out. Workers who have a trade see nothing new. |
| D5 | **Gmail only.** No Telegram, no Viber. |

## 3. What the owner gets

**One email each morning.** The email itself can be read without opening a file. Photos are in the PDFs.

```
Subject: Morning Progress Report, Thu 24 Dec 2026: 2 sites, 5 workers

SITE A · 4 workers · 14 photos
  Finished (BOQ): 45%, BOQ last saved 20 Dec
  ELECTRICAL   Worker 1: "Installed the kitchen outlets"
  CARPENTRY    Worker 2: "Fixed the cabinet doors"
               Worker 3: "Installed two wall cabinets"
  CEILING      Worker 4 (Helper): "Helped put up the ceiling boards"
  No Time Out: Worker 5

SITE B · 1 worker · 3 photos
  Finished (BOQ): not recorded
  PAINTING     Worker 6: "First coat, second floor bedroom" (late, from Tue 22 Dec)

NO WORK RECORDED: Site C, Site D

Attached: Site-A.pdf, Site-B.pdf
```

(All names and numbers here are made up.)

**One PDF per site that has work**, with the same letterhead as the Site Daily Report:

1. Site, the day or days covered, number of workers and photos.
2. "Finished (BOQ)" with the day the BOQ was last saved, or "not recorded".
3. One section per trade. Under it, each worker's name, note and all their photos (3 to 6), numbered, three across.
4. "No Time Out": workers who timed in and never timed out.
5. Page numbers.

## 4. Rules

1. **When.** 7:00 AM Manila, Monday to Saturday. No email on Sunday. It arrives within about 15 minutes.
2. **What it covers.** Every Time Out that **reached the office** since the last report. Monday covers Saturday and Sunday.
   So each Time Out appears in exactly one report, and none is skipped.
3. **Late.** A phone with no signal can send days later. That work goes in the next report, marked "late" with its own day.
4. **Which site.** The project chosen at Time Out. For "No Time Out", the project chosen at Time In.
5. **Which trade.** The type of work chosen at Time Out when there is one. If not, the worker's position. A helper on an
   older app version, who was not asked, goes under "Helper".
6. **Sites with no work** are listed by name when the site is running and shown to workers. Completed sites and sites hidden
   from workers are left out, unless they have work.
7. **A day with no work anywhere** still sends a short email that says so. Then the owner knows the report is running.
8. **Office interns (OJT)** time in at the Office, not at a site, so they are not in this report.
9. **Old kind of Time Out** (one photo, no work photos): the note is shown and the photo is left out, because it may be a face.
10. **No money.** No price, pay, budget or contract amount anywhere. No worker location.
11. **The report changes nothing.** It does not touch attendance, the BOQ, payroll or any money table. The "% finished" is
    only read from the BOQ. Photos do not change it.

## 5. The new question in WorkMate

On the last Time Out step, above the note:

```
TYPE OF WORK TODAY          tap one
[ Carpentry ] [ Electrical ] [ Ceiling ] [ Painting ]
[ Tiling ]    [ Masonry ]    [ Plumbing ] [ Other ]

What did you do today?
[ ______________________________ ]
```

- **Who sees it:** a worker or team leader whose position is blank, Helper, Laborer, Worker or Team Leader. Anyone whose position
  is a trade ("Electrical Works", "Mason") sees today's screen. Text in brackets after a position is ignored, as in
  Weekly reports.
- **Not shown** for a Time Out at the Office.
- Those who see it must tap one before **SUBMIT TIME OUT** works. Nothing is chosen in advance, so yesterday's answer is
  never sent by mistake.
- It works offline. The answer waits on the phone with the photos and note.
- Time Out stays three steps. Time In does not change.
- The office sees the answer beside the worker's position in Attendance and in Weekly reports, for example "Helper · Ceiling".

## 6. The office card

On **Attendance › Weekly reports**, main owner only:

```
┌ Morning progress report ─────────────────────────┐
│ [ On ●]   Every morning at 7:00, Monday-Saturday │
│ Send to:  office@example.com               ✕     │
│           [ type an email…        ] [Add]        │
│ Each address gets worker names and site photos.  │
│ Last sent: Thu 24 Dec, 7:06 AM                   │
│                                    [Save]        │
└──────────────────────────────────────────────────┘
```

- **Off until the owner turns it on.** The company inbox is filled in to start.
- Up to 5 addresses, with the same checks as the Site Daily Report card. It is a **separate list**, so adding a client there does
  not send them this report. Addresses are in Bcc, so no one sees the others.
- The last line says **Last sent**, **Not sent yet**, **Gmail not set up yet**, or **Problem: … · will try again**.

## 7. Goals, non-goals, anti-goals

**Not in the first version**
- Money, purchases and expenses. These can be added after the progress report works well.
- Telegram, Viber, Messenger, and any alert on the phone.
- A percent worked out from photos.
- Editing or approving the report before it is sent.
- Sending an old report again from the office card.
- "I can't come today", days worked at payroll and crew check. They are separate features.

**A failure even if it works**
- A worker who **cannot Time Out** because of the new question: on an old app version, offline, or with an unknown answer.
- A Time Out missing from every report, or shown in two.
- A morning with no email and nothing on the card to say why.
- A peso amount, or a face photo shown as progress.

## 8. Approaches

| | How | Trade-off |
|---|---|---|
| **A, picked** | Time Out photos, sent by **Gmail** through the sender the Site Daily Report already uses | Free, nothing to install, and a record stays in the inbox. The owner opens a PDF to see photos; the email body carries the rest. |
| B | A plus a short **Telegram** message | Faster to read on a phone. It needs one more app, a bot and its key, and site photos on Telegram's servers. The owner chose Gmail only. It can be added later. |
| C | The supervisor's **Site Daily Report** as the source | Has problems and tomorrow's plan, but needs a supervisor to fill in one more form. The owner chose the workers' own photos. |

Viber was looked at and dropped: a bot has a monthly fee, plus a charge per message.

For the type of work, a **new column** was picked over adding the word to the note. The note stays the worker's own words, and grouping does not
depend on reading text.

## 9. Notes for the builder

**Database — 0149** (0148 is taken by the quick site report design of the same day; check `origin/main` and live first)
- `attendance_records.timeout_work_type text` (null = not asked). Values: `carpentry`, `electrical`, `ceiling`, `painting`, `tiling`,
  `masonry`, `plumbing`, `other`.
- `attendance_time_out` gains a last argument `p_work_type text default null`. Start from the **live** body (0129's, not 0119's).
  Drop the 14-argument one and create the 15-argument one in one transaction, then restate the grants. Older apps call by name
  and keep working. **An unknown value is saved as null and never refused.** A repeat of the same event still returns the
  saved row first.
- One SQL function decides the trade from the position, on top of `att_position_trade` (0120). It maps the known words to the eight types
  ("Electrical Works" → Electrical, "Mason" → Masonry). A trade it does not know keeps the office's own words as its heading.
  The app has the same list of general positions; one shared test table keeps the two the same.
- `att_week_report` also returns `timeout_work_type`.
- Settings, runs and sites get their own tables with no client access. Main-owner functions read and save the card.
  Service-role functions claim, finish and fail, as in 0131/0132.
- A run is one company and one sending day, unique, so two timers cannot make two reports. It stores its start and end times. The
  window is `timeout_received_at > start and <= end`. **End** is 7:00:00 AM that day, even when the run opens later.
  **Start** is the end of the last run that was **sent**, so a failed day is covered by the next report. The first run after
  the switch is turned on starts at 7:00 AM on the sending day before, so a long pause does not send weeks of old work.
- Days covered = the Manila work dates from the start's day up to the day before the end. "No Time Out" = records on those work dates
  still open, or closed by the office without a Time Out. "Late" = a work date before the first day covered.
- If Gmail accepts an email and the function stops before saving that, the retry can send it twice. This is the same rare case
  accepted in 0132. A fixed Message-ID per run helps Gmail join the two.
- `sr_company_sites` leaves out Additional Works folders, and `attendance_projects_for_admin` needs a signed-in user. So the site list needs its own
  query by company, with the same sites the Time In picker offers.
- "% finished" is `ll_folder_progress` (0113), only for Project Control folders.

**Sender**
- A new Edge Function, called by `dacs-notify` in its existing 5-minute run with `REPORT_EMAIL_KEY`. No new timer and no new
  secret; it uses `GMAIL_APP_PASSWORD`. It must not delay or stop the Site Daily Report emails or the alerts.
- From 7:00 AM on a sending day, the first call opens the run. **Each call builds one site's PDF** and keeps it in a private
  bucket, because a function gets only 2 seconds of CPU. When all are built, one call sends the email. Files are removed 14 days later.
- Live attendance photos average 187 KB and the largest is 377 KB (24 Dec 2026). Six workers with six photos each is about 7 MB, up to 13 MB.
  **Measure CPU first** with a 36-photo site. If it does not fit, split a site into parts by trade.
- Keep the PDFs in one email under 18 MB, because encoding adds about a third and Gmail stops at 25 MB. Above that, send a
  second email marked "2 of 2".
- A failed step is tried again with 0132's timing until 6:45 AM the next sending day. After that the run is closed as failed, and
  **its Time Outs go into the next report**, so nothing is lost.
- A photo that cannot be read prints "Photo could not be loaded" and the PDF still goes.
- Reuse the letterhead, text cleaning and date helpers in `sr-report-email/doc.mjs` instead of copying them.

**WorkMate — 0.25.0**
- The question goes on the `describe` step. The saved-Time-Out table goes to version 3 with a `work_type` column. A row
  saved by an older version sends exactly what it sends today.
- Send `p_work_type` only when there is an answer, so an app that is newer than the database can still Time Out without one.
- Check at 360 dp with large letters (×1.3).

**Tests**
- Window: a Time Out exactly at 7:00:00, late ones, Monday, a pause, a failed day, two timers at once.
- Old 14-argument calls, unknown work type, repeated event, offline row from version 2.
- Grouping: every position in use, blank, brackets, a trade not in the list.
- No money table is read or written (`tests/money-math.test.js`), and no peso sign in the email or PDF.
- PDF with 0 photos, 1 broken photo and 36 photos.

## 10. Order of work

1. Database and tests.
2. Sender and PDF, checked with test records.
3. Office card, and the type of work in Attendance and Weekly reports.
4. The WorkMate question.

Steps 1 to 3 already give a working report. Until step 4 reaches the phones, helpers' work is under "Helper".

**Going live, one yes from the owner for each:** the database update, the sender, the timer, Dacs Web, then WorkMate.
WorkMate 0.24.0 (phone alerts) is tested and published first, because its Time Out reminder is what gets the photos sent.

**Before the report has real content**
- Workers start using Time In and Time Out for real. No Time Out with work photos is recorded yet (24 Dec 2026).
- The owner turns on every running site that is still hidden from workers.

## 11. Calls made by the builder (the owner can change these)

- The report counts a Time Out by when it **reached the office**, so late ones are never lost.
- One email a day with one PDF per site, not one email per site.
- A separate address list from the Site Daily Report.
- An email is sent even when no site had work.
- Eight types of work, and only one can be chosen per day.
- The label is "Type of work today", because the note under it already asks "What did you do today?".
