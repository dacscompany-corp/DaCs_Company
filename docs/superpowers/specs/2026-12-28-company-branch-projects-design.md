# Company branch projects — cost only, no client, no billing

**Date:** 28 Dec 2026 · **Status:** approved by the owner 28 Dec 2026. Built 29 Dec 2026: 0152 is live; the website is not pushed and the nightly alert (`dacs-notify`) is not released.
**Screens:** Project Management (`js/pm-admin.js`, `admin.html`), its Reports, Profit Sharing, Project Closeout, the
partner portal, the nightly phone alert.

## 1. Why

Some Project Management jobs are the company's and the partners' **own branches**, for example **MCU** and
**Crossroad**. Nobody is billed for them. The system treats every job as a client job, so a branch is asked for a
budget, sends "bills" to a client who does not exist, shows a negative cash balance, and counts as a loss in Profit
Sharing. To quiet the warning, a ₱100,000 budget and a ₱100,000 payment were typed into Crossroad. Neither is real.

**Goal:** mark a job as a company branch once. From then on it records and shows **costs only**, and it never disturbs
the figures of real client jobs.

## 2. What the owner decided (28 Dec 2026)

1. MCU and Crossroad are company and partner branches and have **no billing**.
2. Crossroad's ₱100,000 was typed in only so there would be no warning. It is not real money.
3. The way to build it is a **switch on the project**, in the same project list.

Everything else in this document is a proposal, for the owner to correct.

## 3. Goals, non-goals, anti-goals

**Goals**
- One switch, **Company branch**, on the project form. The job stays in the same list, with a tag.
- All costs already entered stay exactly as they are, and new ones are entered the same way.
- Every screen that talks about budget, billing, payment, cash, warranty reserve or sharing leaves them out for a branch.

**Non-goals**
- No branch income, sales or rent. A branch has costs only.
- No splitting of a branch's cost between the owner and the partner.
- No change to Project Control. The old "Crossroad" folder there is a different record and is not touched.
- No change to Los Churreros Baliuag, which also has no budget. The owner did not name it as a branch.
- The known closeout error for client jobs with no client email is a separate fix.

**Anti-goals (a failure even if it works)**
- A record must never be deleted or rewritten to make a figure look right. Crossroad's ₱100,000 stays on file.
- A branch must never send, print or create anything that asks someone to pay.
- A client job must never be treated as a branch by a guess.
- Turning the switch on must not change the figures of any other job.

## 4. Approaches

1. **A switch on the project (chosen by the owner).** One list, one place to enter costs, and the costs already on MCU
   and Crossroad stay where they are. The cost: each screen that shows billing has to check the switch.
2. *A separate Branches page.* Cleaner apart, but a second place to learn, and the existing entries of MCU and Crossroad
   would have to be moved. Not chosen.
3. *Guess it from "no budget" or "no client email".* No switch to press, but wrong: real client jobs such as Gateway
   Mall have no client email, and a new client job starts with no budget. Rejected.

## 5. The switch

- A **Company branch** switch at the top of Add / Edit project: *"Our own branch. Costs only: no client billing, no
  budget and no profit sharing."* Off for every existing and new project. The owner turns it on for MCU and Crossroad.
- **Owner accounts only.** Staff see the tag, not the switch, and the database refuses the change from a staff account.
  Reason: the switch takes a job out of profit sharing and final billing.
- **Only while the job is open.** A completed or terminated job keeps the kind it was closed as, because its final bill
  and warranty reserve are already recorded. Reopen it first (Edit project, then save) to change it. The database refuses
  this too.
- When it is on, the form hides Client Email, Project Budget, Management Fee, Financial agreement and Project Terms.
  **Client Name** reads **Branch owner** and stays required, because every list shows and sorts by it. Partner Email
  stays: it is how the partner sees the job. "Pending Agreement" is not offered; a branch saved with it becomes Active.
- **Hidden boxes keep their saved values**, so switching off brings them back. One exception: the management fee is saved
  as **0**, which re-computes the days not yet paid by the rule the form already uses (days marked paid are left alone).
  After switching off, the fee has to be typed again. MCU and Crossroad are already at 0.
- If the job has payments on record, saving asks first: *"This project has ₱100,000 of payments on record. They stay on
  file but will not be counted while this is a company branch."*

## 6. What each screen does for a branch

| Screen | Stays | Changes |
|---|---|---|
| Project list | Name, place, status, progress, receipts to encode, Open | **Company branch** tag · "Spent so far ₱…" in place of the budget (owner accounts only) · no "Add budget", no "Agreement not signed yet" · not in "Budget of active projects" · no "has no budget yet" |
| Filter buttons | Active, No work in 30 days, Completed, All; branches appear in these too | **Branches**, shown once there is at least one. It lists every branch of the year, whatever its status |
| Project header | Name, switcher, status | **Company branch** tag |
| Tabs | Overview, Daily Expenses, Contracts, Procurements, Progress | **No Money tab**, on the computer and on the phone. An old link or a switch from another job's Money tab opens Overview |
| Overview | Cost breakdown, cost trend, recent days | One figure, **Total cost so far**. No budget %, cash receipt, warranty reserve, sharing, payment status or payment requests. The printed report matches |
| Daily Expenses | The form, contract jobs, photos, Undo, past days | See §7 |
| Contracts | Everything | Nothing |
| Procurements | Everything bought or assigned to the company | "Assigned to Client", "Bought by Client" and "By client" are not offered. A saved item keeps its status |
| Progress | Milestones, updates, reports | "Client" reads "Branch owner" |
| Project costs report and statements | Every cost line and total | "Client" reads "Branch owner", the signature line reads "Partner", and a statement is titled **Cost statement** |

## 7. Daily Expenses words

The day is saved in the same table with the same fields and status, so every cost figure works as before. Only the words change.

| Now | For a branch |
|---|---|
| Send bill to client / Send the change | **Save the day's costs** / Save the change |
| Not sent yet · Change not sent · Sent to client | Not saved yet · Change not saved · **Saved** |
| The client sees this bill only after you send it. | These costs are not saved yet. |
| Management fee line, "Client pays" | Not shown. The total reads **Total for the day** |
| Sent this month · Bill sent to client | Saved this month · Costs saved |

## 8. Company-wide figures

- **PM Reports, All Projects:** budget, spent, remaining, cash and sharing cover **client projects only**, and say so.
  Under them, a **Company branches** block gives the branches' total, one line per branch, and "Client projects and
  branches together". It follows the same year and period, and is on the printed report. Without branches the page is as
  it is now.
- **PM Reports, one branch picked:** costs, trend and lists only. Branches sit under their own heading in the picker.
- **Profit Sharing:** a branch is left out of All projects and of Groups, and is never "Not linked to a company". A saved
  group that holds one says so, as it already does for a project no longer on the page. Neither saved group holds MCU
  or Crossroad.
- **Project Closeout:** a branch can be completed or terminated. The card says **"Close this branch. No final bill."**
  and shows its total cost. It records the closing date and a closeout entry with nothing to collect. **No invoice, no
  warranty reserve, no client message.** The entry carries no client account, so a blank email cannot stop it.
- **Warranty Fund, "Check for new":** skips branches.
- **Lists that bill or link a client** (labor invoice picker, linking a client account): branches are not offered.
- **Project Control:** unchanged. If a branch is linked to a folder, its contract payments still count there.
- **Cash advances, attendance, site reports, morning report, expense inbox:** unchanged.

A branch's cost is that branch's own project cost. It is never company overhead and never charged to another job.

## 9. Partner portal and phone alerts

- **Partner:** still sees the branch, with the tag. Total cost, cost breakdown, weekly costs, reports, milestones and
  materials stay. Project Contract, Total cash receipt, Remaining cash receipt, "% of budget", the budget KPIs and
  DUE / OVERDUE / PAID are not shown. "Statements of account" reads "Weekly cost statements".
- **Client portal:** does not list branches.
- **Nightly alert:** direct cost, progress and today's expenses stay; Remaining cash receipt and Revolving balance are not
  sent. This is the separate `dacs-notify` program and **needs its own release**. Until then the alert keeps sending them.

## 10. Data and access

- Migration **0152**: `construction_projects.is_branch boolean not null default false`, and one trigger that refuses a
  change of `is_branch` by anyone but an owner account (`BRANCH_OWNER_ONLY`) or on a closed job (`BRANCH_CLOSED`). A new
  project created as a branch follows the first rule. No row is changed by the migration.
- The form sends `isBranch` only from an owner account, so a staff save of other details keeps working.
- Reading rules are unchanged: whoever can see the project today sees it as a branch.
- Staff amount rules are unchanged. The new "Spent so far" on the card is not shown to staff.
- **Order:** migration, then website, then `dacs-notify`. The website before the migration would make every project save
  fail.

## 11. Left to the builder

- One helper that answers "is this a branch?", used by every screen, instead of the test written out in each place.
- How the switch, tag and Company branches block look, in the existing Project Management style.
- Where "Spent so far" is read. It must use the shared cost rule (`PMShare.directCost`) and at most **one** extra request
  for all branches together: one request per card is what made this page slow before.
- Hiding by data, not by erasing: each screen skips what does not apply and never fills it with ₱0.

## 12. Proof

- **Most likely to go wrong, with a test for each:** a branch still counted in the All Projects budget, cash or sharing
  totals · a branch closeout that creates an invoice or a warranty reserve · the Money tab reached through the switcher
  or an old link · a staff save refused or silently flipping the switch · Daily Expenses still saying "client".
- A frozen case shaped like Crossroad: ₱100,000 budget, ₱100,000 verified payment, ₱198,667 cost. As a branch it shows
  ₱198,667 spent and no other peso figure. Switched off, it shows today's figures again.
- Client jobs: the same figures before and after with no branch switched on.
- The trigger is tested on a local copy of the database as owner, staff and partner.
- Signed-in look by the owner on MCU and Crossroad, on a computer and a phone, and the partner portal.
- Documents to update with the build: `CLAUDE.md`, `docs/DATABASE_SCHEMA.md`, `docs/ARCHITECTURE.md`,
  `supabase/migrations/README.md`.
