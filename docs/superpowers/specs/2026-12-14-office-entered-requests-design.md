# Office-entered requests — the office types in a worker's Messenger request

**Status:** design **APPROVED** by the owner, 14 Dec 2026 ("Approve design"), including the five calls marked "My
call" · **Date:** 14 Dec 2026 · **Migration:** 0136 (the next free
number on 14 Dec 2026; if another migration lands first, take the next free one)

## 1. Intent

Some workers don't send material and tool requests from DAC'S WorkMate. They post what they need in the **Messenger
group chat**. Today the office cannot put those into the system: only a worker or team leader can start a request,
from the phone (`pr_is_requester()`, 0085). So those items never reach the Queue, the Shopping list, Purchasing,
Still to buy or Materials Quotation, and Materials Quotation looks almost empty (live, 14 Dec 2026: one request,
2 items, ever).

This feature lets **the owner or active staff type a request in for the worker who sent it**. Once saved, it is an
ordinary request **in that worker's name** and flows through everything a phone request does.

Owner's words (14 Dec 2026): "some workers send to messenger group chat so theres a way if worker send to messenger
and owner or staff will input this".

## 2. Decisions the owner made (14 Dec 2026)

| # | Decision |
|---|---|
| O1 | Option B: the office makes a **real request** (not a Materials-Quotation-only planning line), so it goes through Queue, Shopping list, Purchasing, Still to buy and Materials Quotation. |
| O2 | The request is in the **worker's name**: the worker who sent the Messenger message is its requester. It shows in their My requests on the phone, and Work Readiness picks its scope from that worker (their contract, then team, then position), exactly as for their own request. |
| O3 | Entry by an **item form** (way A, §5): pick the worker and the project, then add items one by one from the Catalogue. "Paste the Messenger message" (way B) may come later on top of the same form. |

## 3. Goals, non-goals, anti-goals

**Goals**
- A **New request** button in Requests › Queue opens a form in the Queue's pop-up.
- The office picks **who sent it** (an active worker or team leader), the **project** (Main Contract or one of its open
  Additional Works), the worker's **team** if they have one, and the **items**: Catalogue items, or typed items to
  Match later. Quantity, Urgent (with reason and needed-by day) and a note, like the phone.
- Saved once, even on a double click or a retry.
- The office side always shows that the office entered it, and who did.

**Non-goals (this release)**
- Pasting the Messenger text to fill the rows (way B), or reading a screenshot with AI.
- Attaching the Messenger photos. They stay in Messenger. (The phone's photo rules are worker-only; office photo
  upload for requests would need its own storage rule.)
- Naming an "intended member" per line (a leader-only phone feature).
- "Request Again" links to a worker's history.
- Choosing the weekly batch on the form (see §6.4).
- Any change to the WorkMate app. No new APK. (The phone shows the request as the worker's own; the pre-filled
  note, §6.4, is what tells them the office entered it.)

**Checked while writing (14 Dec 2026):** `pr_ops` and `pr_events` have no check on `kind`, so `office_submit` needs
no table change; `pr_office_teams` (0111) already returns each team's members; `wr_lines_autopick` runs after the
line insert and reads the requester from `pr_requests`, which exists by then.

**Anti-goals — this fails if any of these happen, even if it "works"**
- The phone's own save step (`pr_submit_request`) changes. Workers send requests through it live; it stays
  byte-for-byte as 0090 left it.
- The office can enter a request in the name of someone who isn't an active worker or team leader **of this
  company**, or for another company's project.
- A double click or a network retry makes **two** requests.
- There is no record of **which office account** entered it, or that record can be edited afterwards.
- Anything here reads or writes a peso, an expense, a purchase or Spent / Earned / Profit. Requests hold no money
  (0085); that stays true.

## 4. Constraints from the project

- Plain HTML + vanilla JS, no build step; office v5 look: the Queue is drawn by `SplitView.render`, and its `primary`
  button opens a page in the same pop-up (the way Materials Quotation's **Add supplier prices** does — a pseudo id
  handled in `onSelect`).
- Writes go through a `security definer` function; workers and the office never write `pr_*` tables directly (0085,
  0086).
- New column → new migration, `DATABASE_SCHEMA.md`, and the shim needs nothing (requests are read only through RPCs).
- Office test: `pr_is_office()` (0094: owner or staff, active). Company: `data_owner_id()`, like every `pr_office_*`
  function.
- Dates: Manila local; never `toISOString().slice(0,10)` for a day key (the needed-by day).
- Requests hold no money, so staff see everything in this form. No staff hiding is needed.

## 5. Approaches considered

**How the office enters the items**

| Way | What | Trade-off | Picked? |
|---|---|---|---|
| **A. Item form** | Pick worker, project, then add items one at a time from a Catalogue search, with quantity. | Exact: every Catalogue item is matched, so Materials Quotation prices show at once. Slower for a long list. | **Yes (O3)** |
| B. Paste the message | Paste the chat text; each line gets the closest Catalogue item suggested (Materials Quotation's matching); the office checks and saves. | Faster for long lists, but Messenger text is messy (Taglish, nicknames), so many rows need fixing; more to build. | Later, on top of A |
| C. AI reads text or screenshot | AI turns the message or a screenshot into rows. | Most convenient; costs per use, needs checking anyway, biggest build. | Dropped for now |

**How the server saves it** — one sensible way: a **new, office-only function** (`pr_office_submit_request`) that
runs the same checks as the phone's and writes the same rows. Changing the phone's function to accept an "on behalf
of" person was rejected: it is the live path for every worker request, and a mistake there stops workers sending
requests. Letting the office write the tables directly is ruled out by 0085/0086 (all writes through checked
functions).

## 6. How it works

### 6.1 Data (migration 0136)

- `pr_requests.entered_by uuid references profiles(id)` — **null** for a request the worker sent from the phone; the
  office account that typed it in otherwise. Set only by `pr_office_submit_request`; nothing ever changes it.
- No other table changes. The rows written are exactly the phone's: one `pr_requests`, its `pr_lines`, one
  `pr_line_portions` each, one `pr_events` row, one `pr_ops` row.

### 6.2 `pr_office_submit_request(p_op uuid, p_worker uuid, p_request jsonb) returns jsonb`

`security definer`, `search_path = public`. `p_request` has the phone's shape:
`{ folder_id, work_id, team_id, note, lines: [{ kind, catalog_item_id, description, spec, unit, category, quantity,
urgent, urgent_reason, needed_by, notes }] }`.

In order:
1. `pr_is_office()` or `OFFICE_ONLY`. `p_op` and `p_request` present or `BAD_OPERATION`.
2. **Retry-safe:** advisory lock on `pr_op:<office uid>:<p_op>`; if `pr_ops` has (office uid, `p_op`), return its
   stored result. (Same pattern as the phone.)
3. Owner = `data_owner_id()`.
4. **The worker:** `p_worker` is a profile with role `worker` or `teamLeader`, active, of this company
   (`coalesce(owner_id, id) = owner`) — `pr_office_people()`'s own rule — or `NOT_A_WORKER`.
5. **The project:** `folder_id` is a top-level Project Control folder of this company, named, **not completed**;
   `work_id` (default = `folder_id`) is the folder itself or one of its own named, not-completed Additional Works
   children. Otherwise `DESTINATION_CLOSED`. *(My call: the office is not held to the phone's "open to workers"
   gate — Allow requests / on today's Time In list — because that gate decides what a worker can pick on the phone,
   and a hidden or upcoming site can still need materials. Completed projects stay refused.)*
6. **The team:** optional; if given, a team of this company and `pr_is_current_member(team, p_worker)`, or
   `NOT_IN_TEAM`.
7. **The lines:** the phone's checks, word for word: 1–100 lines (`NO_LINES`, `TOO_MANY_LINES`), kind / description
   / unit (`BAD_LINE`), quantity > 0, ≤ 1,000,000, at most 3 decimals (`BAD_QUANTITY`), urgent needs reason and
   needed-by (`URGENT_NEEDS_REASON`), a Catalogue item must be active, this company's and the same kind
   (`BAD_CATALOG_ITEM`). `ref_kind` / `ref_id` / `intended_member_id` are ignored (never stored).
8. **Batch:** `pr_batch_for(owner, now())` — the week the office saves it.
9. Insert `pr_requests` with `requester_id = p_worker`, `entered_by = auth.uid()`, `client_op_id = p_op`,
   `drafted_at = null`, `received_at = now()`; the lines and portions exactly as the phone does.
10. `pr_events`: `actor_id = auth.uid()` (the office account), `kind = 'submitted'`, detail
    `{ lines, batch_id, entered_for: p_worker, entered_for_name: pr_person_name(p_worker) }` (the name as it was
    then, so the history line can say whom it was entered for).
11. Return the phone's result shape (`request_id, received_at, batch_id, cutoff_at, purchase_on, delivery_on,
    line_ids`), stored in `pr_ops` with `kind = 'office_submit'`.

Grants: `revoke all … from public, anon; grant execute … to authenticated` (the function checks the office itself).

Everything downstream needs no change because the request is ordinary: Work Readiness's `wr_lines_autopick` trigger
reads the requester (the worker); `pr_my_requests` shows it to the worker (`mine = true`) and to their team's current
leader; the worker may change quantity or cancel it from the phone, as their own; the office acts on it in the Queue
as on any request; Purchasing, Still to buy, Stock, Tools and Materials Quotation read it like any line.

### 6.3 What the office sees afterwards

- `pr_request_doc` (0090's version, copied unchanged) gains one key: `entered_by_name` (null for phone requests).
- **Queue card:** sub-line keeps "from Juan dela Cruz"; a small chip **Entered by office**.
- **Request pop-up:** "Requested by **Juan dela Cruz** · entered by Ana Reyes (office)".
- **History line** for the `submitted` event with `entered_for`: "Ana Reyes entered this request for Juan dela Cruz"
  (instead of "Sent the request").
- Materials Quotation's cards keep "requested by Juan dela Cruz" (the worker), unchanged.

### 6.4 The form (Requests › Queue › **New request**)

```
New request                                                        ✕
For a request a worker sent another way (Messenger, a call).
It is saved in the worker's name and shows on their phone.

Who sent it        [ Juan dela Cruz · W-0012          ▾ ]
Project            [ Sample Residence                 ▾ ]
Work               [ Main Contract                    ▾ ]   (only when the project has open Additional Works)
Team               [ Team Marco                       ▾ ]   (only the worker's current teams; "No team" allowed)

Items
  ┌ Cement · Portland, 40 kg (bag)     Qty [ 30 ] bag   ☐ Urgent           Remove ┐
  ┌ Tie wire · #16 (kg)                Qty [  5 ] kg    ☑ Urgent  Needed by [16 Dec] Reason [ ...] Remove ┐
  [ Search the Catalogue: name, size or unit…  ]   or  [ Type an item not in the Catalogue ]

Note (shows on the worker's phone)   [ Entered by the office (Ana Reyes) from Messenger. ]

This week's batch: cutoff Sat 20 Dec 12:00 noon · buy Mon 22 Dec

                                              [ Cancel ]  [ Save request ]
```

- **Who sent it:** active workers and team leaders (`pr_office_people`), searchable by name or worker number.
- **Project / Work:** not-completed Project Control projects (`pr_office_projects`, completed ones left out); Work
  lists Main Contract and the project's open Additional Works.
- **Team:** the chosen worker's current teams (from `pr_office_teams`' members); pre-picked when there is exactly
  one; "No team" otherwise allowed.
- **Items:** the Catalogue search is the Queue's own (`pr_office_catalog`, active items only, name / spec / brand /
  aliases); a picked item fills kind, description, spec, unit and category from the Catalogue. **Type an item**
  asks kind (Material / Tool), description, spec (optional) and unit — it lands under "Match to the catalogue
  first" in Materials Quotation, like a worker's typed item. The same item may be added twice (two rows) only with a
  warning line "Already on this request".
- **Note:** pre-filled "Entered by the office (<office name>) from Messenger." and editable. It is the request's
  ordinary note, which the phone already shows. *(My call: the phone app has no place for an "entered by office"
  label without a new app version, so the note carries it. A real phone label waits for a later WorkMate build.)*
- **Urgent** opens Needed by (a Manila date, today or later) and Reason, both required — the phone's rule.
- **Week:** a line under the form says which batch it will go to (the batch `pr_batch_for` would pick now — shown
  from `pr_office_batches` / the cutoff rule). To use another week, the office moves it afterwards with the existing
  **Move to another week** step. *(My call: no week picker, to keep one rule for when a request is "received".)*
- **Save:** one click. The browser makes one operation id when the form opens and reuses it for every retry of that
  form, so a slow network or a double click never makes two requests. The Save button is disabled while saving.
  On success the form closes, the Queue reloads and opens the new request.
- **Leaving with unsaved rows** (✕, Escape, outside click): "Discard this request? The items you added will be lost."

### 6.5 Error messages (plain words)

| Server | On screen |
|---|---|
| `OFFICE_ONLY` | Only office accounts can enter requests. |
| `NOT_A_WORKER` | Pick an active worker or team leader. |
| `DESTINATION_CLOSED` | That project or work is completed or no longer exists. Pick another. |
| `NOT_IN_TEAM` | This worker is no longer in that team. Pick another team or No team. |
| `NO_LINES` | Add at least one item. |
| `TOO_MANY_LINES` | A request can have up to 100 items. Split it into two. |
| `BAD_LINE` | Each item needs a description and a unit. |
| `BAD_QUANTITY` | Quantities must be more than 0, with up to 3 decimals. |
| `URGENT_NEEDS_REASON` | An urgent item needs a reason and a needed-by day. |
| `BAD_CATALOG_ITEM` | One of the Catalogue items was switched off or changed kind. Pick it again. |

## 7. Money model

Outside the money model, like all of `pr_*` (0085). No price, amount or cost is read or written; the request only
becomes money when someone records a purchase in Purchasing, as today.

## 8. Files the builder will touch (fan-out)

- `supabase/migrations/0136_office_entered_requests.sql` — column, `pr_office_submit_request`, `pr_request_doc`
  (0090 copy + `entered_by_name`), grants. Add it to `supabase/migrations/README.md`.
- `js/requests-admin-queue.js` — the **New request** primary button; pseudo id in `onSelect`; reload and open the new
  request after saving; empty-state text "New ones appear here as soon as a worker sends them, or when the office
  enters one."
- `js/requests-admin-new.js` (new) — the form. `<script>` tag in `admin.html` next to the other `requests-admin-*`
  files, with the usual cache-buster.
- `js/requests-admin-core.js` — the history label for an office-entered `submitted` event; error texts (§6.5).
- `js/requests-admin-detail.js` — "entered by … (office)" in the request pop-up; the Queue card chip.
- A stylesheet only if the form needs rules the Queue's don't have.
- Tests: a new `tests/workmate-office-entry.test.js` (or a section in `tests/workmate-requests-office.test.js`):
  the function exists, is office-guarded, checks the worker rule, never touches `pr_submit_request`'s body (compare
  it with 0090's), writes `entered_by = auth.uid()`, stores `pr_ops`; and the existing tests that fence
  `pr_request_doc` updated for the new copy. Add the new file to `package.json`'s test list if suites are listed.
- `docs/DATABASE_SCHEMA.md` — `pr_requests.entered_by`.
- `CLAUDE.md` — one line under Money invariants / Requests: office-entered requests (0136) are in the worker's name,
  `entered_by` is fixed, the phone's `pr_submit_request` is untouched.

## 9. Left to the builder

- The form's exact layout and CSS inside the v5 pop-up.
- How the Catalogue search ranks results (reuse the Queue's / Materials Quotation's matching).
- Test naming and where the checks sit.

## 10. Done when

1. `npm test` green; `node --check` on every changed JS file.
2. 0136 applied live and checked (column present; function present with the right grants).
3. In the browser as **owner** and as **staff**: enter a request for a test worker with one Catalogue item and one
   typed item → it appears in the Queue with **Entered by office**, the pop-up shows who entered it, the Shopping
   list shows both lines, Materials Quotation shows the Catalogue item's prices and the typed item under "Match to
   the catalogue first".
4. Double-clicking Save makes one request.
5. The test worker's phone shows it in My requests (test account, never a real worker's without asking).
6. Live test rows cleaned up afterwards — named files / rows only, real requests untouched.
