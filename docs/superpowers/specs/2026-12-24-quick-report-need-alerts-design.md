# Quick site report and alerts for needs — short design

**Date:** 24 Dec 2026 · **Status:** **APPROVED** by the owner, 24 Dec 2026; built the same day; migration 0148 and the alert sender (`dacs-notify`) LIVE 24 Dec 2026, the website not yet. One wording was split while building: S4 says "for today" when it is wanted today · **Builds on:** 0130 to 0134 (Site Daily Report),
0147 (phone and office alerts)

---

## 1. Why

Site supervision is live, but no real supervisor uses it yet: one report from the owner's test account, and 2 of 20
sites assigned (checked live, 24 Dec 2026). Before the first real supervisor starts, the report must be **quick to send
every day**, and a supervisor who asks for something must **see that the office answers**.

**Success:** on a normal day the supervisor only confirms and changes what is different, and nobody has to open a page
to find out that a need was raised or answered.

**Non-goals:** the site history page, photo captions, photos kept without a signal, and the weekly summary. They come
later, each with its own design.

**What would make this a failure even if it works:** a crew list nobody checks because it is already filled in, or so
many alerts that people turn them off.

## 2. What the owner decided

| Decision | Answer |
|---|---|
| Which features first | Quick report + alerts for needs |
| How alerts are switched on in the office | **One shared switch**: the existing "Alert this device" |

## 3. Approaches

**Quick report.** One sensible way: fill it in on the phone while the supervisor watches. Filling it in overnight on the
server was dropped, because the supervisor would not see what was added and the emailed PDF would miss it.

**Alerts**

| | Approach | Trade-off |
|---|---|---|
| **A** ✅ chosen | Site needs join the office alerts of 0147, under one switch | The new alert system is changed and tested again. No device has it on yet, so now is the safest time |
| B | A separate switch and sender for site needs | Leaves 0147 alone, but the office has two switches and can get two alerts at once |
| C | Send within seconds of saving | Fastest, but a new part that can fail, and it still needs the 5-minute check behind it |

## 4. The quick report

```
Work done today
  Tile laying, 2nd floor      [Done] [●Ongoing] [Not yet]
  Paint primer, bedroom       [Done] [Ongoing] [●Not yet]   No materials

Tomorrow: work planned
  Tile laying, 2nd floor      still ongoing            ✕
  Paint primer, bedroom       not yet done             ✕
  + Add work

Who works tomorrow            4 workers · same as Tue 23 Dec
  [✓ Worker A] [✓ Worker B] [✓ Worker C] [✓ Worker D]   + Add
```

**Unfinished work**
1. Tapping **Ongoing** or **Not yet** puts that line in Tomorrow's plan at once, with a small "still ongoing" or "not
   yet done" beside it. The words beside it are for the phone only and are not saved in the report.
2. Changing the line to **Done**, or deleting it, takes it out of the plan again. Rewording it rewords the plan line,
   unless the supervisor has already changed the plan line by hand; then it is theirs and nothing touches it.
3. **✕** in the plan removes it, and it stays out unless the supervisor taps Ongoing or Not yet on that line again.
4. A line whose text is already in the plan is not added twice. The plan's limit of 40 lines stays.
5. When a report already sent today is opened to edit, its plan is shown as it was sent. Only a new tap adds a line.

**Tomorrow's crew**
1. A new report starts with the crew of the site's **last full report** ticked (No-work days are skipped), and says which
   day it came from: "4 workers · same as Tue 23 Dec". After any change it only says "4 workers".
2. Someone switched off, or now an OJT intern, is left out. The server already refuses them, so a stale name could
   otherwise block the whole report.
3. The ticked names show first. **+ Add** opens the rest of the company's workers. Today the page shows every worker as
   a button every time.
4. With no earlier report, nothing is ticked and the full list shows, as today.
5. A report already sent, or a draft already on the phone, keeps its own crew.

Nothing else in the report changes: the same sections, the same rules for sending, the same PDF.

## 5. The alerts

**What sends one**

| | When | Who gets it | Title | Text | Opens |
|---|---|---|---|---|---|
| **S4** | A supervisor asks for something | Office devices with "Alert this device" on | **Site need**, or **Site need for today** / **Site need for tomorrow** when it is wanted by then | "Ana R. · Delivery: 20 bags of cement" | Daily Reports › Needs |
| **V1** | Someone presses "I'll handle it" | The site's supervisor | **Mark is on it** | The need's title | Needs on the phone |
| **V2** | The need is Done | The site's supervisor | **Done: 20 bags of cement** | The office's reply, if any | Needs on the phone |
| **V3** | The need is Can't | The site's supervisor | **Can't: 20 bags of cement** | The reason | Needs on the phone |
| **V4** | The office replies to a report | The site's supervisor | **Reply from the office** | The reply | Today on the phone |

**Rules.** These are 0147's own rules, kept the same:
1. **Within about 5 minutes, 7:00 AM to 7:00 PM, Monday to Saturday.** Anything later waits for 7:00 AM on the next of
   those days. Nothing older than 24 hours is sent, apart from what the quiet hours held.
2. **Checked again before sending.** A need already taken, closed or cancelled sends no S4. If a need was taken and
   finished before V1 went out, only V2 or V3 is sent.
3. **One alert, not many.** Three needs in one report make one alert, "3 site needs". Mixed with other news it reads
   "1 new request, 2 site needs".
4. **Nobody is alerted about their own action**, or about anything from before they switched alerts on.
5. **No site or client name and no peso amount** in any alert that is added here. (The existing 4:30 PM reminder keeps
   naming the sites that are not sent.)
6. **Pause** in the phone alerts settings also stops these. It does not stop the 4:30 PM reminder or the 6 PM summary.

**Who counts as the office:** the main owner and active staff, as 0147 has it, but **never an OJT office account**, because
those accounts cannot open Daily Reports.

**Who counts as the supervisor:** whoever has the site **now**. If the site moved, the answer goes to the new supervisor,
who is also the one who sees the need on the phone.

**The switches**
- **Office:** the same **"Alert this device"** button, shown in Requests as now and also in the Daily Reports header.
  Turning it on in one place turns it on in both. Its hint adds "or a supervisor asks for something".
- **Supervisor:** "Turn on the 4:30 PM reminder" becomes **"Alerts on this phone"**, with a small line under it: "The 4:30
  PM reminder and the office's answers". One switch for both. Nobody has it on yet, so nobody's choice changes meaning.
- **iPhone:** as today, alerts work only after the site is added to the Home Screen.

**Opening an alert** never throws away typed work. If a report is open on the supervisor's phone, it stays open.

## 6. What changes

| Part | Change |
|---|---|
| New migration **0148** | `sr_report_start_at` also returns the last crew. `al_queue` accepts the new kinds and a supervisor audience. `al_collect`, `al_office_drop_reason` and `al_office_claim` learn S4. A new server-only claim function hands out V1 to V4, using `sr_push_subscriptions` (kind `reminder`) for the phones |
| `cloudflare-worker-notify/worker.js` | One more step in the existing 5-minute run, for the supervisors' alerts. No new schedule |
| `js/site-report-core.js`, `js/site-report-phone.js`, `css/site-report.css` | The quick report, the switch's words, opening an alert |
| `js/phone-alerts.js`, `js/daily-reports-admin.js` | The switch in the Daily Reports header, opening Needs from an alert |
| Tests | `sr_daily_report`, `al_alerts` (PGlite), `site-report`, `site-report-push`, `phone-alerts-web`, and `npm test` |
| Docs | `DATABASE_SCHEMA.md`, migrations `README.md`, `ARCHITECTURE.md`, the two CLAUDE.md lines on Site Daily Reports |

**Rules kept:** outside the money model (the §AC fence stays); Manila time decided by the server; only
`js/site-report-data.js` calls `sr_*` and only `js/phone-alerts.js` calls `al_*` in the browser; the alert code only
**reads** the needs and replies, so a fault in alerts can never stop a need from being saved.

**Order on the live system, each step with the owner's own OK:** migration 0148 → the `dacs-notify` worker → the web code.
An older page keeps working with the new database, and the other way round.

**Checking it:** the tests, then one real run with the test supervisor on Barlin Residence: raise a need, take it, finish
it, and see all three alerts on a real phone and a real office browser. A need raised in the test stays on record.

## 7. Calls made by Claude, for the owner to check

1. An answer on a **report** (V4) also alerts the supervisor, not only answers to needs.
2. When a **second** office person takes over a need, the supervisor gets no alert. The phone still shows the new name.
3. Supervisors' alerts follow the same 7 AM to 7 PM hours as the office's.
4. Alerts leave out the site's name, because site names are often the client's name and alerts show on a locked screen.
5. "+ Add" hides the company's other workers until tapped, so the crew list stays short.

## 8. Left to the builder

How a plan line remembers which work line it came from (kept in the phone's draft, never sent), the names of the new
functions and columns, and the exact spacing within the page's existing look.
