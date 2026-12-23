# WorkMate: phone alerts (design)

**Status:** approved by the owner on 22 December 2026. Built and tested on the computer on 23 December 2026 (WorkMate
`0.24.0+1041`, migration `0147`). **Migration 0147, the `wm-alerts` function and the `dacs-notify` worker are live** (23 Dec 2026, off for everyone); the rest is not live, not committed, and not yet tried on a real phone.
**App:** DAC'S WorkMate (`C:\Users\John Aerol Tapales\Documents\Dacs WorkMate`), base `0.23.0+1040`.
**Target:** `0.24.0+1041`, one migration (the next free number, `0147` when this was written), one Edge Function,
one addition to the `dacs-notify` worker, and three small additions in Dacs Web.

## 1. Purpose

WorkMate shows news only when someone opens it. A worker who forgets to Time In, or who has a new task, finds out
late or never. The office finds a new request only by opening the Requests page.

Phone alerts tell the right person at the right time, and one tap opens the right screen.

**Why the reminders matter most:** in the September 2026 records, **43 of 54 Time Ins have no Time Out**. (October to
December records are tests only, owner, 22 Dec 2026. Some September ones may be too.)

**It works when:** a worker with alerts on is reminded only when they really forgot, sees a new task the same working
day, and never gets so many alerts that they turn them off.

## 2. What the owner decided (22 December 2026)

| Topic | Decision |
|---|---|
| What to build first | Phone alerts, before the other proposed features |
| Who it is for | Workers, staff and owners |
| Earlier decision it follows | 12 Oct 2026 (Stage 1c, Q3): no phone alerts in the first My Work release, "push later". This is that later step |

Everything else below was Claude's proposal, approved by the owner with this document on 22 December 2026.

## 3. The alerts

### 3.1 Workers and team leaders, on the phone

**Reminders.** The phone sends these itself, so they work with no signal.

| # | When | Only if | Title | Second line | A tap opens |
|---|---|---|---|---|---|
| R1 | 8:50 AM | Not timed in yet | Time In now | Huwag kalimutang mag-Time In. | Time In |
| R2 | 9:20 AM | Still not timed in | You have not timed in | Hindi papasok ngayon? Balewalain ito. | Time In |
| R3 | 5:30 PM | Timed in, no Time Out | Time Out before you go home | Huwag kalimutang mag-Time Out. | Time Out |
| R4 | 8:00 PM | Still no Time Out | You have not timed out | Mag-Time Out kung tapos ka na. | Time Out |

- The office can change each time, or leave it empty to turn that reminder off.
- R1 and R2 come Monday to Friday by default. The office picks the days. They skip a date when every site open to
  workers is marked closed that day.
- R3 and R4 can come on **any** day, because someone who timed in on a Saturday can forget too.

**News.** The server sends these, and the phone needs internet.

| # | What happened | Who gets it | Title | Second line | A tap opens |
|---|---|---|---|---|---|
| N1 | The office published a task, or added someone to a published one | Everyone on the task, or the person added | New task | The task's title | The task |
| N2 | The office changed a published task | Everyone who was already on it | Task changed | The task's title | The task |
| N3 | The office sent a task back, or reopened a completed one | Everyone on the task | Task sent back | The task's title | The task |
| N4 | The office cleared the last problem on a task | Everyone on the task | You can continue | The task's title | The task |
| N5 | The office cancelled a task | Everyone on the task | Task cancelled | The task's title | My Work |
| N6 | A member reported a task done | The team's leader | Check this work | The task's title | The task |
| N7 | The office arranged items of a request | Who asked | Your request is being arranged | "3 items · expected Fri 26 Dec" | The request |
| N8 | The office changed or cancelled an item | Who asked | The office changed your request | "Open it to see what changed" | The request |
| N9 | 7:30 AM on a working day, with tasks unread or unchecked since the day before | That person | You have work to read | "2 tasks to read · 1 to check" | My Work |

N9 comes at most three working days in a row for the same tasks. After that the office's existing "Not acknowledged
after 24 hours" list is where it is followed up.

### 3.2 Staff and owners, from Dacs Web

They use Dacs Web, so their alerts come from the browser, on a computer or a phone, on each device where they turn
them on.

| # | What happened | Title | Second line | A tap opens |
|---|---|---|---|---|
| S1 | A worker sent a request (not one the office entered for them) | New request, or **Urgent** request | "Juan D. · 4 items" | Requests |
| S2 | A worker reported a problem on a task | Problem on a task | "Juan D. · the task's title" | Work Plan |
| S3 | A worker reported "I don't have it" or "It is broken" for a tool | Tool problem | "Juan D. · Tool 12" | Tools |

When several happen together, one alert covers them: "3 new requests, 1 problem".

### 3.3 "Your items arrived" is not possible yet

An earlier message to the owner promised this alert. **The system cannot know it.** Receiving is recorded only for
goods bought for the **warehouse** (`stk_receive` refuses any other line with `NOT_WAREHOUSE`). Goods bought straight
for a site have only an expected date. N7 therefore says "being arranged" and "expected". An arrival alert needs
someone to record the delivery at the site, which is a separate feature.

## 4. Rules that keep alerts useful

1. **No alert for your own action.**
2. **Quiet hours.** News and office alerts go out 7:00 AM to 7:00 PM, Monday to Saturday, Manila time. Anything
   later waits until 7:00 AM on the next of those days. Reminders follow their own times.
3. **Checked again before sending.** If the task was already read, the person was taken off it, or the request was
   cancelled by the worker, the alert is dropped.
4. **One alert per thing.** A newer alert about the same task or request replaces the older one on the screen. Eight
   items arranged together make one alert.
5. **Never money.** No price, total, pay or payment appears in any alert. Workers may not see procurement amounts
   anywhere, and alerts show on a locked screen.
6. **No client or project name** on a worker's alert. The home-screen widget follows the same rule, because site
   phones lie where anyone can read them.
7. **No pay or attendance penalty** follows from an alert (work plan design, §10).
8. **The app stays the record.** My Work, Requests and "Needs you" on Home show everything with alerts off. There is
   no separate inbox.
9. **Old news is dropped.** Anything not sent within 24 hours is not sent, apart from what quiet hours are holding.
10. **No flood on the first day.** A person gets alerts only for things that happen after their switch was turned on.
11. **Pausing** stops news and office alerts at once, and what happens during the pause is not sent later. Reminders are
    kept on each phone, so a pause, a new time or a switch turned off reaches them the next time WorkMate opens online.

## 5. What people see

**On a locked phone**

```
┌──────────────────────────────────────┐
│ WorkMate                     8:50 AM │
│ Time In now                          │
│ Huwag kalimutang mag-Time In.        │
└──────────────────────────────────────┘
```

**Asking for permission** (Android 13 and newer must ask). It shows once, on Home, after sign-in. It never shows
during a Time In or Time Out, or over the temporary-password screen.

```
  Get alerts from WorkMate?
  We remind you to Time In and Time Out,
  and tell you about new tasks.

  [ Turn on alerts ]      Not now
```

**Profile** gets one row, for workers and team leaders with the switch on:

```
  Phone alerts                      On  ›
  Phone alerts      Off · Tap to turn on  ›
```

It opens a small page with the state, a button to the phone's own settings, and **Send a test alert**, which shows
an alert at once. The person installing WorkMate uses it to check each phone.

Android's settings list two kinds, so a worker can silence one and keep the other: **Time In and Time Out** and
**Tasks and requests**.

**Dacs Web**

- **Users → Navigator:** a **Phone alerts: On / Off** switch beside Easy Requests, for workers and team leaders, main
  owner only. Under it: "Phone ready", "Alerts are off on the phone" or "Not set up yet".
- **Attendance → Sites & schedule:** a **Phone alerts** card with the four reminder times, the days, and
  **Pause all alerts**.
- **Requests:** an **Alert this device** switch, for owners and active staff.

## 6. Approaches

| | Approach | Trade-off |
|---|---|---|
| A | The server sends everything | One place for all rules. A Time In saved with no signal is unknown to the server, so it would remind someone who already timed in |
| B | The phone checks for news every so often | No Google account needed. News comes late, and each check would use the sign-in in the background, which this app avoids on purpose because it can sign the worker out |
| **C** | **The phone does the reminders, the server sends the news (proposed)** | Two mechanisms to build. Each does what it is good at: reminders are right with no signal, and news comes within minutes |

**Why C fits this app:** the phone already saves today's Time In and Time Out where Android can read them without
opening the app (the home-screen widget uses it), and a job already runs on the server every 5 minutes (the
site-report email).

## 7. How it works

### 7.1 Reminders

- The phone asks the server for its reminder times for the next 14 days whenever WorkMate opens with internet, saves
  them, and sets the next alarm. With no internet for 14 days, reminders stop until WorkMate opens online again.
- When the alarm fires, native code reads the widget's saved day (`workmate_widget`, `widgetStateFor`) and decides:
  **NotTimedIn** allows R1 and R2, **Working** allows R3 and R4, and anything else shows nothing. No Flutter engine
  starts.
- Alarms are set again after a restart, an app update, and a change of the phone's clock or time zone.
- **Timing:** Android 12 and newer can make an ordinary alarm up to an hour late, which would make R1 useless. Use an
  exact alarm: `USE_EXACT_ALARM` on Android 13 and newer (granted automatically), `SCHEDULE_EXACT_ALARM` limited to
  Android 12 and 12L. Google Play restricts the first one, but WorkMate is not on Google Play. If an exact alarm is
  refused, use an ordinary one.
- A tap uses today's launch path (`EXTRA_START_FLOW`), so `resolveStartFlow` still decides. If the worker already
  timed in on another phone, they land on Home.

### 7.2 News

1. Every 5 minutes `dacs-notify` wakes a new Edge Function, `wm-alerts`, on the **existing** `*/5` schedule. The free
   Cloudflare plan allows 5 schedules and 4 are used, so no new one is added.
2. `al_collect()` reads `wp_events`, `pr_events` and `tl_problems` from the last 24 hours and writes one alert per
   event and person, never twice (unique on source, event and person). **No existing function or trigger changes**, so
   a fault in alerts can never stop a request, a task or a Time In.
   The records behind each alert: N1 `published`, or `revised` for a person added since; N2 `revised`; N3 `sent_back`,
   `reopened`; N4 `blocker_cleared` when `wp_task_blocked` is now false; N5 `cancelled`; N6 `reported_done`, to whoever
   `wp_can_check` allows; N7 `portion_arranged`; N8 `office_quantity_changed`, `office_line_cancelled`, `portion_moved`,
   `conflict_resolved`, `reduction_resolved`; S1 `submitted` with `entered_by` null; S2 `blocker_reported`; S3 a new
   `tl_problems` row. N9 is worked out at 7:30 AM from `wp_acks` and `wp_can_check`. `edited` (nothing the worker sees
   changed) sends nothing.
3. `wm-alerts` takes the alerts that are due, checks them again (§4, rule 3), and sends them through **Firebase Cloud
   Messaging**, Google's alert service. It is no-cost and needs no payment method.
4. Office alerts (S1 to S3) go out from `dacs-notify` with its existing browser-alert code, at most 20 per run.
   The Firebase work stays out of that worker because its free plan allows 10 ms of computing per run.
5. A failed send is tried again after 5, 15 and 60 minutes. A phone Google says is gone is removed.

Expect news within about 5 minutes.

**Arriving on the phone:** a small native service shows the alert. It must not start a Flutter engine or touch the
sign-in. The alert carries the id of the account it is for, and the service shows it **only if that account is the one
signed in**. Site phones are shared, and a sign-out made with no signal cannot reach the server.

**A tap** opens the exact task or request once the app is ready. It waits through start-up, and is dropped at sign-in,
Terms and a required update, as a widget tap is. It never interrupts a Time In or Time Out in progress.

### 7.3 Server

New tables, closed to every client role and reached only through functions, as in 0137:

| Table | Holds |
|---|---|
| `al_accounts` | A row = phone alerts are on for that person (who set it, when) |
| `al_settings` | One row per company: four reminder times, the days, paused or not |
| `al_devices` | One row per phone: its Firebase address, the account, whether alerts are allowed on it, last seen. The address is unique, so the next person to sign in on a shared phone takes it over |
| `al_office_devices` | One row per browser with **Alert this device** on |
| `al_queue` | Each alert: who, what, its target, when due, sent or dropped, tries |

| Functions | Who may call |
|---|---|
| `al_me()`: my switch and my reminder times for 14 days | The worker or team leader |
| `al_device_save()`, `al_device_remove()` | The signed-in account, own phone only |
| `al_set()`, `al_settings_save()` | Main owner (`ojt_is_main_owner`) |
| `al_company_list()`, `al_settings_get()` | Owner and active staff |
| `al_office_device_save()`, `_remove()`, `_has()` | Owner and active staff, own browser only |
| `al_collect()`, `al_claim()`, `al_done()`, `al_failed()` | The server only |

Outside the money model: no peso column, and nothing feeds Spent, Earned or Profit.

### 7.4 Phone

- Alerts are decided where OJT and Easy Requests are decided, at launch and at sign-in. Offline, the saved answer
  counts, else off. An APK that finds no `al_me` behaves as off, so the order of release does not matter.
- **OJT interns** get reminders only, because their phone has only attendance. **Buyers** get none in this version.
- **Sign-out** cancels every alarm, clears shown alerts, forgets the saved times and removes the phone from the
  server. With no signal, the account check in §7.2 covers it.
- Alerts are optional. If anything in them fails, the app starts and attendance works as today.
- The release APK must stay under 50 MB (0.23.0 is 43.4 MB). Check it after adding Firebase.

## 8. Not in this version

"Your items arrived" (§3.3), the owner's morning summary (its own feature, next), meeting notes, tool handovers, app
update alerts, alerts for buyers on the phone, a list of past alerts, and iPhone (WorkMate is Android only).

**What would make this a failure even if it works:** so many alerts that workers turn them off, a reminder to someone
who already timed in, one worker's alert on another worker's screen, or any peso amount in an alert.

## 9. Limits to know

- Some phone brands stop background apps to save battery, and their alerts can be late or missing. **Send a test
  alert** and the install check find these phones, and the phone's battery settings usually fix it.
- If someone force-stops WorkMate, nothing arrives until they open it again.
- News needs internet and Google services on the phone. Reminders need neither.
- If a worker says no to the permission, nothing shows. Profile and the Navigator both say so.

## 10. Build order

| Part | What | Needs |
|---|---|---|
| 1 | Reminders R1 to R4, permission, Profile row, the switch and the settings card | Nothing new |
| 2 | News N1 to N9 | The Firebase project |
| 3 | Office alerts S1 to S3 | Nothing new, and no app update |

Parts 1 and 2 go out in **one** WorkMate version, because every publish makes every phone update. Do it before the
crew installs WorkMate.

**Testing**

- Database tests (PGlite) for who gets what, never twice, own actions, quiet hours, the 24-hour limit, the first-day
  rule, permissions and company separation.
- Kotlin unit tests for the reminder decision, written as a pure rule like `WidgetRules.kt`.
- Flutter tests for the permission sheet, Profile row, tap targets, sign-out and account switch.
- On a real phone with the test accounts W-0005 and W-0007: with and without signal, after a restart, app closed, and
  two accounts on one phone.

**Live steps, each with its own approval:** the migration, the Edge Function, the worker, Dacs Web, the APK, then the
switch for the test accounts, then the crew. The switch is off for everyone when it ships.

## 11. What only the owner can do or answer

1. **The usual finish time.** The system has a start time (9:00 AM) but no finish time. The 11 September Time Outs do
   not agree: a quarter were before about 5:00 PM and half were after 7:25 PM. This document uses 5:30 PM and 8:00 PM,
   and the office can change both later.
2. **A Firebase project** (part 2 only): create it with the company's Google account and add two Android apps,
   `com.dacs.workmate` and `com.dacs.workmate.debug`. Put its private key into Supabase's secrets yourself. The key
   must never go into chat, the app or git.

**Found while checking, not changed:** the site "Agner Residence - TJP" has a start time of **1:43 AM**, probably
typed by mistake. The site is off for attendance now. Fix it before turning it on, or everyone there counts as late.

## 12. Left to the builder

File names and code layout, exact table columns, library versions (the app's floor is Android 7, API 24; check that
the chosen Firebase version supports it), the look of the small pages within the app's existing sheets and cards, and
the wording of error messages.
