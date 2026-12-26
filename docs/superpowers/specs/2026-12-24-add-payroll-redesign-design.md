# Add / Edit Payroll redesign — simple questions with a live pay slip

**Date:** 24 Dec 2026 · **Status:** Add Payroll drawn and approved by the owner 24 Dec 2026 ("Yes, build it"),
on the understanding that Edit Payroll gets the same look during the build. **Built 24 Dec 2026** (both pop-ups);
checked in the browser signed out with made-up workers and the save captured. A real signed-in save is still to do.
**Mockup:** Design canvas "Add Payroll", boards *Main*, *Opens*, *Two jobs*, *Government*, *Phone*
(https://claude.ai/artifact/22JLC9uU4NzkoSkFXZX3NG).

## 1. Why

The pop-up is hard for someone who is not techy: office words (*Labor category*, *Overhead / Indirect Labor*,
*Liability*, *Milestone*), D / O / L badges, a list of every contract in the project, small text, and nothing that
shows what is about to be saved.

**Goal:** someone who is not techy records a payment without help and sees exactly what will be saved.

## 2. Goals, non-goals, anti-goals

**Goals**
- One plain question at a time on the left; a pay slip, a short checklist and **Save** on the right.
- Only the named worker's contract jobs are listed; the other jobs are one tap away.
- What is missing is said in words under its own question.

**Non-goals**
- No change to the money rules, the billing period picked, the split between jobs, or the over-cap stop.
- No new data field, column or migration.

**Anti-goals (a failure even if it works)**
- Staff must not learn a contract's total: no bar, balance, "Fully paid" or live over-cap note for them.
- A contract job must never disappear without a way to reach it (Out Source and daily jobs included).
- A ticked job must never turn into Regular pay without the person choosing it.
- The form must never refuse to save without saying why.

## 3. Approaches

1. **New look on top of the old fields (chosen),** as in Add Expense (15 Dec 2026). Every old input keeps its id and
   stays what `handleAddPayroll` / `handleEditPayroll` read; `js/add-payroll-ui.js` draws the buttons, the job list
   and the slip from them and writes choices back.
2. *Make the save read the new buttons* — rejected: it rewrites the save the money tests fence.
3. *A separate new pop-up* — rejected: two copies of the split, over-cap and petty cash rules.

## 4. What it does

**Questions, in order:** What is this payment for? (Work on site / Office or supervision / Government contribution →
Whose contribution is it?) · Who are you paying? + Their work · Which job is it for? + Which part of the job? · How
much did you pay? · How did you pay? · Whose money was used? (only where offered today) · When did you pay? · Anything
to keep with it? (photo, note).

**Changes in behaviour** (told to the owner before the approval):
1. On site pay for a worker who has contract jobs: a job or **Regular pay** must be ticked. With no contract job,
   Regular pay is ticked by itself.
2. Choosing a known worker fills in **Their work** — only into an empty box, or over an earlier filled-in value.
3. The date is a **day only**. It stays optional; petty cash still needs one.

**Matching a worker to their jobs:** same typed name (spaces and capitals ignored), plus every contract linked to the
same WorkMate account as one of those. Two people with one name both show, told apart by worker number.

**Changing the name** unticks the old worker's jobs, and then Regular pay is not ticked by itself.

**Whose petty cash:** with two or more buyers nobody is picked in advance.

**Edit Payroll** is the same form with one job at a time (one row is one contract's drawdown). It never asks for a
choice the row did not have: no contract shows as Regular pay. A saved time is kept while the day is unchanged.

## 5. Found while building

- **`splitGroup`** was date-and-time + worker. With a day only, two split payments to one worker on one day would be
  read as one payment (`lcFirstPayment`, cash advances), so the save time now goes in it too.
- **The single payroll receipt** always printed a time; a day-only date would print "8:00 AM". It prints a time only
  when one was recorded.
- **The mockup's over-cap note for staff was left out.** Shown while typing, it would let the balance be found by
  trying amounts. Staff keep today's stop at Save, which names no figure.
- **Short laptop screens** hid the checklist under the slip, so below 900px high the slip is tighter and Cancel sits
  beside Save.

## Added after the build (24 Dec 2026)

- **Pay on a worker's row** (Project Control › Labor) opens Add payroll for that worker: name, work, and the job when the
  row has exactly one. With several jobs they are listed and the person ticks; staff and owner get the same rule, so it
  says nothing about which job is fully paid. The amount is never filled in. (`startWith` in
  `js/add-payroll-ui.js`, called by `openAddEntry`.)
- **Add payroll always opens empty** (owner, 24 Dec 2026): closing it clears what was typed, so an old amount or GCash
  never lands on the next worker's payment (`closed`, called by `closeExpModal`). Edit is filled from its row.
- **Text size**: the questions side uses Add Expense's sizes (questions 15px); boxes stay 16px on phones.
- **Box size** (owner, 24 Dec 2026): on a computer the boxes are smaller (inputs and buttons 38px, job rows and the amount
  44px) with less space inside and between them, and each card's icon sits in its corner. At tablet and phone width they keep
  finger size (44px, job rows 50px). CSS only, in `admin.html`; Add and Edit share it.
- **"Which part of the job?" is required** (owner, 24 Dec 2026) in Add and Edit, whenever a contract job is ticked: Advance
  (vale), Progress or Final. Regular pay and office pay do not show the question. An older entry saved without an answer
  asks for it once when it is edited (so section 4's "never asks for a choice the row did not have" no longer covers this
  one). With no job ticked the answer is cleared, so it never carries over to the next worker or job. The column stays
  nullable: old rows are untouched.
