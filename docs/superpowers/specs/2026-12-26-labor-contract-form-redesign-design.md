# New / Edit Labor Contract redesign — plain questions with a live agreement

**Date:** 26 Dec 2026 · **Status:** drawn, approved ("Yes, build it") and built 26 Dec 2026. Not yet tried signed in.
**Mockup:** Design canvas "New Labor Contract", six boards (one job, first opens, something missing, many jobs,
paid per day, phone) — https://claude.ai/artifact/EFRp6ZG3yv8W4gYUhM2aFG.

## 1. Why

The pop-up is hard for someone who is not techy: office words (*Lumpsum*, *Cap*, *Pay Type*), needed and optional
boxes mixed together, and nothing that shows what is about to be saved.

**Goal:** someone who is not techy records a contract without help and sees what will be saved.

## 2. Goals, non-goals, anti-goals

**Goals**
- One plain question at a time on the left; the agreement, a short checklist and **Save** on the right.
- Only the boxes the chosen kind of agreement needs are shown. Optional things come last.
- What is missing is said in words under its own question.

**Non-goals**
- No change to the money rules, the cap, `capHistory`, the signed-agreement upload, or the server's reason rule.
- No new data field, column or migration.
- ~~Project Management's own forms keep their look.~~ Done the same day at the owner's word: §7.

**Anti-goals (a failure even if it works)**
- A WorkMate account must never be suggested or picked by name (0113: the main owner chooses).
- Editing an old contract must not be refused by this screen for something the server allows.
- The form must never refuse to save without saying why.

## 3. Approaches

1. **New look on top of the old fields (chosen)**, as in Add Expense and Add Payroll. Every input keeps its id and
   stays what `handleSaveLaborContract` and `LinkedLabor.formOpened` read; `js/labor-contract-ui.js` draws the names,
   the agreement and the checklist from them.
2. *Rewrite the save around new fields* — rejected: it touches a save that Linked Labor's history depends on.
3. *Three steps with Next / Back* — rejected: the form is short, and one page shows everything at once.

## 4. What it does

**Questions, in order:** Who are you hiring? + Their work · Are they from outside, or on your team? (Pakyaw /
In-house) · What did you agree on? (One job, one price / Many jobs, one price / Paid per day) · the job, or the list
of jobs and a short name · the total agreed price (none when paid per day) · Anything to keep with it? (signed PDF,
note) · Show it on their WorkMate app? (main owner, New only) · Why are you changing it? (Edit only).

**Changes in behaviour** (told to the owner before the approval):
1. **The job must be filled in** on a new contract. An old contract saved without one can still be edited without
   adding it: on a signed or paid contract, adding it is a change of terms and would then need a reason.
2. **A known name**, tapped or typed, fills in their work — on a new contract only, and only into an empty box or
   over an earlier filled-in value (on an old contract their work is one of its terms).
3. **Many jobs: the short name is optional.** Left blank on a *new* contract, the job names joined with commas are
   saved as the name. On Edit a blank stays a blank.

**Out Source** is the same pop-up with its own words: no trade, no Pakyaw / In-house question (a vendor is never on
the team; the saved value is untouched) and no WorkMate account.

**The reason (Edit)** is not in the checklist. The server asks for it only when the *terms* of a signed or paid
contract change; a note alone needs none. When it refuses, the form says so under *Why are you changing it?*
instead of in the pop-up message, which sat on top of Save on a laptop screen.

**The signed copy** differs from the drawing in one way: the drawing removed it with one tap on its box. Built,
the box picks another file and *Remove the signed copy* is its own link, so one wrong tap cannot drop a signed
agreement.

## 5. Build order

| # | What | Files | Proof |
|---|---|---|---|
| 1 | Pure half: known people, names to tap, the agreement and checklist | `js/labor-contract-ui.js` | `tests/labor-contract-ui.test.js` U… |
| 2 | Markup and styles, old ids kept | `admin.html` | M… |
| 3 | Hooks: opened, refresh, ready, the blank name; plain words | `js/expenses-module.js`, `js/linked-labor.js` | H… |
| 4 | Edit and Out Source | the same files | M…, H…, on screen |
| 5 | Module map, test list | `docs/ARCHITECTURE.md`, `package.json` | `npm test` |

**Most likely to go wrong, and the test for each:** a hidden `required` amount blocking a daily save (M2) · the
daily ↔ fixed lock no longer finding its radios (M1) · a signed contract with no job name refused on Edit (U7) · a
vendor's name offered as a worker (U2) · typed text drawn as HTML (H5).

## 6. Found while building

- Two openings close together: the first one's late account list could appear in the second form (Out Source, or an
  Edit). `LinkedLabor.formOpened` now drops an answer that comes after another opening.
- Checked on screen signed out, with made-up workers and saving stubbed: one job, many jobs, paid per day, Out Source,
  Edit of a signed contract, a picked PDF and the account list; at 1440, 1366, 768 and 375 wide.

## 7. Project Management's two forms (owner: "Yes, do it too", 26 Dec 2026)

`#pmLaborContractModal` and `#pmOutsourceContractModal` have the same look, from the same script (one form builder,
three id prefixes) and one copy of the changing words. `pmLcSave` / `pmOcSave` read the same fields and write the
same columns as before.

**The same three rules** apply: a new contract needs its job, an old one saved without a job can still be edited, and a
blank short name on a new many-jobs contract becomes the job names.

**What stays different from Project Control**
- No *Their work*, WorkMate account or reason: `pm_labor_contracts` has none of them.
- Out Source keeps the *Pakyaw / In-house* question, because its cards and statements show the answer.
- Out Source offers *One total price* and *Paid per day* only. Many jobs for a vendor is made by merging, and editing a
  merged one leaves its jobs untouched.
- The names to tap come from the project's own contracts, last paid first by its daily bills.

**Two repairs on the way**
- A click outside no longer closes these two forms (Project Control's never did): dragging over typed text and letting go
  outside the box could throw everything away.
- Save is switched off while it saves. Nothing stopped a second press while a PDF uploaded, which could record the contract twice.
