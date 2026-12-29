# Labor screen redesign — one grouped list in plain words

**Date:** 24 Dec 2026 · **Status:** the owner chose **option A with option B's top part** on 24 Dec 2026 and asked for it to be built.
**Built 24 Dec 2026**; checked in the browser signed out with made-up workers, as owner and staff, from 320 to 1360 wide. A signed-in look
with real workers is still to do.
**Mockup:** Design canvas, page *Labor option A* (https://claude.ai/artifact/22JLC9uU4NzkoSkFXZX3NG).
**Screen:** Project Control › Labor (`LaborDrill` in `js/portal-app.compiled.js`, styles `.lbr-*` in `css/expenses-mvp.css`).

## 1. Why

The screen speaks office words (*Raise cap*, *Ledger*, *Direct*, *Liability*, *Over cap*), puts eleven buttons on every job, and
its **Remaining to Pay** subtracts overpaid jobs from the ones still owed, so it can go negative and hide what is still owed.

**Goal:** someone who is not techy sees who still has to be paid, how much, and pays them, without training.

## 2. Goals, non-goals, anti-goals

**Goals**
- Top (from option B): title with the agreed price in a sentence; *Print and settings*, *New contract*, *Add payment*;
  Workers / Out Source, search and the payment filter in one row.
- **Still to pay** and **Paid so far**, then workers in four groups: Still to pay, Paid more than the agreed price,
  No agreed price, Fully paid.
- A worker opens in place: payments with **Left after**, photo, receipt, edit, delete; everything else is in
  one row of job buttons, each with one line saying what it does (§6; it was a **Job options** menu until 28 Dec 2026).

**Non-goals:** no change to any money rule, payment, contract, print or server call. No new field, column or migration.

**Anti-goals**
- Staff must not learn a contract's total: no agreed price, balance, bar, group, "Fully paid" or "over" for them, only what
  was paid, in one A–Z list. The screen must read the same whatever the agreed price is.
- No payment may disappear: one whose contract was deleted is listed under **Other payments**.

## 3. Approaches

1. **One list that opens in place (option A, chosen)** — the most workers on one screen. Gets long when opened.
2. *Worker cards with a pop-up (option B)* — like the other office screens; fewer workers fit. The owner kept only its top part.

## 4. How the figures read

| Figure | Rule |
|---|---|
| Still to pay | sum of what is left on each job that has an agreed price and is not overpaid |
| Over the agreed price | sum of the overpayment, on its own line, never subtracted from Still to pay |
| Paid so far | every payment here, all dates: within the price + over it + pay with no agreed price |
| Left after (each payment) | agreed price − payments made through a linked Project Management project − folder payments up to that one, oldest first |

- Daily jobs, and a job with no agreed price, are never "left", "over" or "fully paid".
- Totals and balances cover **all dates**; the date filter at the top of Project Control and the payment filter only choose which
  payments are **listed**. When some are not listed the job says "Showing 3 of 8 payments".
- Pesos show centavos only when there are any. They were rounded to whole pesos before.
- Search matches a worker or a job and keeps that worker's payments; before, finding a job by name hid its payments.
- *Download the list* gives the payments of the workers shown.

## 5. Old words to new

Raise cap → Raise the agreed price · Edit contract → Edit the contract · View → See files · Link account / Account → WorkMate account ·
History → See changes · End / Reopen → End this job / Reopen this job · Merge → Combine N jobs into one · Export CSV → Download the list ·
Worker / Out Source template → Blank agreement form · Direct / Liability → Work pay only / Government contributions only ·
Labor → Workers. **Ledger** is gone: its *remaining after* and photos are in the payment list.

## 6. Icons to save space (28 Dec 2026)

The owner found an opened worker too tall and asked for icons from the library already in use, Lucide. Mockup:
https://claude.ai/artifact/EYhCugjwng46WPiAwrx3Yf.

**Approaches:** A, an icon with a short word (**chosen by the owner**); B, icons only, with the name on hover. Both are the same height, and
icons like *Raise price*, *Changes* or *End job* are hard to guess without their word.

- **Payment buttons** are icons; each word is written once, over its column. The Photo column shows only when a listed payment has a photo.
- **Job options** is gone. Its buttons are always on screen in three boxes: prints · the job · *End job* and *Delete*. The full name and the
  one-line explanation show on hover or keyboard focus, and are read out by a screen reader. A worker with several jobs has the prints, with
  *Combine jobs*, under the jobs.
- **On a phone** (860 px and below) the dots beside a payment open its buttons, one payment at a time, and the job buttons are a small grid
  with the word under the icon.
- A trade that is also the job name ("Painting Works, Painting Works") is written once.
- Unchanged: every action, who sees it, and every figure. Staff still get only *Edit* and *Delete* on a payment.
- The icon shapes are copied into `LBR_ICONS` (Lucide 1.96), so the screen does not depend on the icon script loading.
