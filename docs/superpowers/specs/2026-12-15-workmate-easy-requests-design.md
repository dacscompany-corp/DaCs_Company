# WorkMate: Easy Requests, a second look for the Requests tab, switched on per worker (design)

**Status:** owner decisions taken 15 December 2026 (below); this spec awaits the owner's review.
**App:** DAC'S WorkMate (`C:\Users\John Aerol Tapales\Documents\Dacs WorkMate`), base `main` at `0b9f15d`
(0.21.0+1035). **Target:** `0.22.0+1036`.
**Server:** one small migration in Dacs Web (the next free number; `0137` when this was written) and one switch in
Users → Navigator.
**Source:** the Claude Design canvas "WorkMate Requests redesign"
(https://claude.ai/code/artifact/70aa147a-7833-4056-86b1-e133d5833e33), board **"Modern version"**. The boards
"Requests prototype" (too busy) and "Simple version" (plainer, one question per screen) are **not** built.

## 1. Purpose

Some workers are not comfortable with phones. Today's Requests tab asks a lot of them at once: filter chips, one long
New request form, an item editor with a Material/Tool switch, member and scope choices, small mono labels, and words
like "Pending sync". They give up or post what they need on Messenger (see the 14 Dec office-entered requests spec).

Easy Requests works like the shopping and delivery apps most workers already use: **where it goes** is set once at
the top, they **tap a type of item or search**, put things in a **basket**, and **send**. A sent request is followed
like a parcel. Big buttons, pictures, plain words.

The office turns Easy Requests on for the workers who need it. Everyone else keeps today's screens, unchanged, until
the owner decides what to do with the old look.

## 2. Owner decisions (15 December 2026)

| Topic | Decision |
|---|---|
| Look | The canvas board **"Modern version"**. |
| Rollout | **Old and new side by side, behind a switch** (approach B, §3). |
| Who flips it | **The office, per worker**, like the OJT switch. It follows the account, not the phone: site phones are shared. |
| Team question | **Asked together with the project, before any item** ("Who is it for?" at the top of the Deliver to sheet): the team decides which scopes fit and which members a leader may name. |

**My calls** (made while writing; the owner should check them):

| # | Call | Why |
|---|---|---|
| C1 | Only the **main owner** sets the switch, in Users → Navigator beside Buyer and OJT. | Same rule and place as the two switches that already exist. |
| C2 | The switch is **off for everyone** when it ships. | Nobody's phone changes until the office chooses. |
| C3 | A typed-in item ("Write it") gets a **Material / Tool** choice, default Material. Picked items keep the catalogue's kind. | The server needs the kind; tools are issued, not bought. |
| C4 | **Scope** ("Which part of the work?") shows in the item sheet **only when more than one fits**. Otherwise the office picks, as today. | The office relies on it when the worker knows; most workers never see it. |
| C5 | A **team leader** names who an item is for in the item sheet, only for a material on a request for a team they lead. | Leader-only today; kept, out of everyone else's way. |
| C6 | **English only.** Refusal reasons show the English sentence of today's copy table, without the Tagalog line. | Double lines felt overloaded. A full-Tagalog switch is a separate, later task. |
| C7 | **Ask again** shows up to 6 recent items, then a **See all** card that opens today's Find previous screen. | Keeps Request Again's filters for older items. |
| C8 | The urgent date offers **Today, Tomorrow, and the next two days**, plus **Other day** (today's date picker). | Four big buttons cover most cases; any date stays possible. |
| C9 | Each kind of problem gets its own words and button (§6.6): refused request → **Fix it**; refused change, photo or scope step → reason and **OK** (today's Dismiss); line conflict (`needsResolution`) → "The office is sorting it out", no button, not in the red card. | "Fix it" only where the worker can fix something; without OK a refused change stays red forever. |
| C10 | **Home's** New request shortcut opens the Easy Requests tab; its Fix / Finish rows open the Easy screens. | Otherwise the worker who needs the easy look lands in the old one from Home. |
| C11 | An item already in the basket opens in the sheet to edit; the sheet offers **Add it again as another item**. | Two lines of one item (different member, scope or urgency) stay possible. |
| C12 | Removing an item **with photos** asks first (today's wording); without photos it goes at once with **Undo**. | `removeLine` deletes the photo files, so Undo could not bring them back. |
| C13 | The item sheet, when editing, has **Change the item**: a picked item opens the item list and the new pick replaces it, keeping amount, urgent, photos and note; a typed-in item opens Write it, filled in. | Needed to fix a refused request ("no longer in the list") without losing the item's settings. |
| C14 | The **type tiles** come from the catalogue's own `category` values (§6.2), not a fixed list. | Categories are free text the office types (0092); a fixed list would hide items. |
| C15 | **Deliver to** starts on the project the worker **timed in at today**, when it matches an open destination; otherwise the last one they used; otherwise empty. | Most requests are for today's site. Never sent without the worker seeing it on the basket. |
| C16 | The **basket is one draft**: the unsent draft changed most recently (C22). Other drafts show in My requests as **Draft**; opening one makes it the basket, and the old basket stays a draft with a message saying so. **Save for later** (C21) sets the basket aside. | Matches the shopping model without losing today's several-drafts behaviour. |
| C17 | The tracker's four steps are **Sent → The office got it → Being arranged → Delivery**, and step 4 is done when every open item is arranged. There is no "delivered" step. | The app knows expected delivery dates (`delivery_on`), not deliveries. |
| C18 | Delivery dates are shown as **expected**: "Expected delivery <date>" from today's `nextDelivery`, unchanged. Every portion gets its batch date when the request is received (0085 `pr_batch_for`), so the date is there from the start. **On hold outranks** the date: a request with held items says so first. | Matches Home's existing "Next delivery" line and the old sheet's "Expected <date>"; "On hold" is what stops workers resending. |
| C19 | **Fix it** depends on the refusal reason (§6.7 table). The red box always shows today's English sentence for that reason. | The server says why, not which item; each reason has one place to fix it. |
| C20 | A request the office **has**, where only a change, photo or scope step was refused, keeps its received look with a red **Not saved** pill. The red card counts both kinds and reads "<n> request(s) need you · Tap here to see". | "Problem · tap to fix" on a request the office has could make a worker send it again. |
| C21 | The basket has **Save for later**: it becomes a Draft card in My requests and the basket empties. | Keeps today's several drafts: a worker can hold project A's items and start project B. |
| C22 | Two **small additions under the screens** are allowed, additive only: a last-changed time on drafts (set on every save and by `returnToDrafts`), and a way to find a sent draft's request (through `request_link`). The old look's behaviour does not change; the shared test fake gains the new methods; no other existing test changes. | C16 needs "changed most recently"; See my request must not lose the request when its key changes on landing. |
| C23 | The time-in default (C15) works **online, or from this phone's own unsent Time In**; otherwise it falls back to the last Deliver to used. The attendance database is **not** changed. | Offline support would need an upgrade of the app's most critical store for a convenience. |

## 3. Approaches considered

**How to bring the new look into the app**

| | Approach | Trade-off |
|---|---|---|
| A | Replace the four Request screens. | One look to maintain; everyone changes at once, no way back but a new APK. |
| **B** | **Build the new screens next to the old ones; a switch picks one. (Chosen.)** | The office can try it with a few workers and switch them back. Two sets of screens until the old one is retired. |
| C | Replace one part per release. | Smaller releases; the app is half old, half new in between. |

**Who flips the switch**

| | Option | Trade-off |
|---|---|---|
| **1** | **The office, per worker, on the server. (Chosen.)** | Workers can't get lost toggling; works on shared phones. Needs a migration and a Dacs Web switch. |
| 2 | The worker, in Profile. | No server work, but the workers who struggle most are the least likely to find it. |
| 3 | The office turns it on; the worker can switch back. | Most flexible, most work. |

**Which look** (three clickable boards on the canvas): the first prototype (step by step with everything on show),
the Simple version (one question per screen, plain), and the **Modern version (chosen)**.

## 4. What does not change

- **Everything under the screens**: `ComposeController`, `RequestsController`, `RequestsApi`, `RequestRepository`,
  `RequestSync`, the op queue, `RequestDraft` / `DraftLine` and their JSON, `draftIssues`, `submitPayload`, the photo
  rules (prepared JPEGs, up to 3 per item, sent after the request lands), Request Again's `ref_kind` / `ref_id`,
  scope picks sent as their own operation, `canCancelRequest`, the change-quantity and cancel calls, and the
  leader's read-only view of their team's requests. The Easy screens call the same methods with the same arguments
  the old look would for the same choices. The only additions are C22's two, additive only.
- **The old screens.** `requests_screen.dart`, `compose_screen.dart`, `item_editor_screen.dart` and
  `request_sheet.dart` keep their behaviour. A worker without the switch sees no difference.
- **Drafts are shared.** A draft started in one look opens in the other with every field intact (member, scope pick,
  urgent, photos, notes).
- The server's request rules, every other tab (except where Home opens Requests screens, C10), and office-entered
  requests (they show in the worker's list like any other).

## 5. The switch

### 5.1 Server (Dacs Web migration)

Modelled line for line on the OJT switch (0129), without its events table:

- `req_easy_accounts (user_id uuid primary key references auth.users(id) on delete cascade, owner_id uuid not null,
  set_by uuid not null, set_at timestamptz not null default now())`. RLS on; all access revoked from `public`, `anon`
  and `authenticated` (the same guarded `revoke` block as 0129).
- `req_easy_me() returns boolean`: the caller's own switch; false with no session.
- `req_easy_set(p_user uuid, p_on boolean) returns jsonb`: main owner only (`ojt_is_main_owner()`), a person of their
  own company (`profiles.owner_id = auth.uid()`), role `worker` or `teamLeader`, else `NOT_MAIN_OWNER` /
  `USER_NOT_FOUND` / `EASY_ROLE_NOT_ALLOWED`. Insert on conflict do nothing, or delete. Returns `{user_id, easy}`.
- `req_easy_company_list() returns uuid[]`: the ids with the switch on, for the office list.
- All `security definer`, `search_path = public`, granted to `authenticated` only. Update `docs/DATABASE_SCHEMA.md`.
- **Not** `profiles.allowed_modules`: any account can edit its own list (0098, finding F5).

### 5.2 Office (Dacs Web)

`js/user-navigator.js`: an **"Easy Requests"** switch beside Buyer and OJT, main owner only, shown for `worker` and
`teamLeader`. Loads with `req_easy_company_list`, sets with `req_easy_set`. If the list fails to load, the switch is
hidden with a console warning, as the OJT switch does.

### 5.3 Phone (WorkMate)

- `lib/requests/easy_requests_access.dart`: `EasyRequestsAccess`, a copy of `OjtAccess`'s pattern. It asks
  `req_easy_me`; saves the answer per account (`SharedPreferences` key `req_easy.<workerId>`); offline, it uses the
  saved answer, else **false**; `forget(workerId)` at sign-out.
- Decided where OJT is decided (`AppController`, at launch and at sign-in). The Requests tab in `home_shell.dart`
  builds the Easy screen when the answer is true, today's screen otherwise.
- A change in the office reaches the phone **the next time WorkMate opens or someone signs in**. The look never swaps
  while the worker is on the Requests tab.
- **Release order does not matter:** an APK that finds no `req_easy_me` falls back to the saved answer or false, and
  shows the old look.

## 6. The Easy look, screen by screen

Follow the canvas board for layout, sizes and colours; this section fixes behaviour and words.

### 6.1 Requests tab (Easy home)

One scrolling page, top to bottom:

1. **Title**, the same plain top as every other tab (owner, 19 Dec 2026; it replaces the green greeting): "Requests",
   then "Materials and tools for your projects." It starts below the phone's status bar.
2. **Deliver to** card (C15): pin icon, "Deliver to", the project name, then "<work> · <Just me | team name>", and
   **Change**. Opens the Deliver to sheet (§6.4). With nothing chosen: "Choose a project" / "Where should it go?".
3. **Search bar** ("Search boards, hinges, lights…", words the office's list really has): opens the item list (§6.3) with the keyboard up.
4. **Red card** when any entry is refused (`SyncState.failed`: a refused request, or a refused change on a request
   the office has, C20): "1 request needs you" / "<n> requests need you", "Tap here to see". Opens the first such
   request. Line conflicts are not counted (C9).
5. **What do you need?**: the type tiles (§6.2), 4 per row.
6. **Ask again** (C7): "Things you asked for before", a sideways row of cards: picture tile, name, "Last time: <amount>
   <unit>", a green + badge. The next card peeks in at the edge so the row reads as scrollable. A card opens the item
   sheet with that item (as Request Again: `DraftLine.fromHistory`, keeping its reference). The whole section, See all
   included, is hidden when there is no card to show (typed-in and cancelled items make none).
7. **My requests**: one card per entry (newest first inside each group; problems, drafts, waiting for signal, then
   the rest). Card: building tile, project name, "<n> items · <date>", a status pill, the 4-part progress bar (sent
   requests only), one status line, and a highlight chip when there is one.

   | State | Pill | Bar | Line | Chip |
   |---|---|---|---|---|
   | refused request (never reached the office) | Problem (red) | none | The office could not take it. Tap to fix. | |
   | refused change on a request the office has (C20) | Not saved (red) | as received | A change was not saved. Tap to see why. | as received |
   | line conflict | Office checking (red) | as received | The office is sorting it out | |
   | draft | Draft (grey) | none | Not sent yet · tap to finish | |
   | pending sync | Waiting (brown) | 1 part, brown | Waiting for signal. It sends by itself. | |
   | cancelled | Cancelled (grey) | none | This request was cancelled. | |
   | received, nothing arranged | Received (green) | 2 parts | The office got it | |
   | received, some arranged | Arranging (green) | 3 parts | <a> of <n> items arranged | |
   | received, all arranged | Arranged (green) | 4 parts | All items arranged | |

   Chip, on requests the office has: "<n> items wait for <scope> to start" (pause, brown) when open lines are held;
   otherwise "Expected delivery <Wed 16 Dec>" (truck, green; today's `nextDelivery`, C18).
   A team member's request in a leader's list shows "<First name>'s request" in the meta line and opens read-only.

   **Filter** (owner, 19 Dec 2026): four buttons under the title, each with its count: **All**, **Not sent** (drafts,
   waiting for signal, requests the office refused), **Sent** (everything the office has, a refused change included)
   and **Cancelled**. All four are always in view, never a swipe away. They show only when the requests are of more
   than one kind, and start at All each time the tab opens. A group that becomes empty says "No requests here." The red
   card always counts every request, whatever the filter. A draft with no items and no note is not listed (today's form
   saves one as soon as a project is picked); nothing is deleted. With big letters the pill goes under the project name.
8. When offline with a saved list, one brown line under the search bar: "No signal. Showing what this phone saved on
   <date>, <time>." With no saved list, today's failure notice in English. Pull down to refresh, as today.
9. **Basket bar** (dark green, above the bottom bar) whenever the basket has items: basket icon with the count,
   "<n> items in your basket", **View**. Opens the basket (§6.5). The Requests tab badge stays as today.

Empty states: no requests → "Nothing here yet. Tap a type or search to ask for materials or tools."

### 6.2 Type tiles (C14)

- Built from the catalogue (`RequestReferences.catalog`): **one tile per material `category`**, most items first, A–Z
  when tied, plus one **Tools** tile for every `kind = tool` item. Up to 8 tiles all show. With more (the live list had
  37 types on 19 Dec 2026), the 7 biggest show (Tools counts as one when there is one) and the 8th is **More types**,
  which opens the rest in place and becomes **Fewer types**. Items with a blank category are reached by search and by **Everything** (the item list with no type).
- Each tile: a soft-coloured rounded square with an icon, and the category name under it, whole (up to three
  lines). The pictures of a row line up at the top.
- Icon and colour by keyword in the category name, case ignored, first match wins: the table is `_iconWords` in
  `lib/requests/easy/type_tiles.dart`. It covers the construction words of the board and every type on the live list
  (kitchen, basket, wardrobe, partition, door, sliding, drawer, lock, handle, edgeband, light, furniture, …); anything
  else → box. Tools → wrench.
- If the office's categories are messy, they tidy them in Dacs Web's catalogue editor; the phone needs no change.

### 6.3 Item list (search or one type)

- Top bar: back, and a search box ("Type what you need") with a green border.
- Title: the type's name with an **All types** button that clears it; or "Results" while searching; or "Everything".
- One row per item: name, "<size> · <unit>" (· Tool), then the supplier's code small on its own line ("Code …", split
  off the end of the spec; some items differ only by it), and **+ Add**. A picture tile stands before the name in
  Results and Everything; in one type's list it would be the same on every row, so it is left out there. An item already in the basket
  shows "In your basket: <amount> <unit>" in green and an **Edit** button instead. A row opens the item sheet.
- "Nothing in the list has that name." when a search finds nothing.
- **Can't find it? · Write it** at the bottom: opens Write it with the search text as the name.
- The basket bar shows here too.

**Write it** sheet: "Write the item", "The office will find it for you." **What is it?** (name); **Is it a material
or a tool?** (two-part switch, C3); **Counted in** (pc, bag, box, kg, m, set, can, L, and **Other** with a typed
unit); **Next: how many** opens the item sheet for it. Missing name or unit: "Write what the item is." / "Pick how it
is counted." X closes it.

### 6.4 Deliver to sheet

"Deliver to" and X. **Who is it for?** first, only for a worker in at least one team: a two-part switch **Just me** /
<team> (one button per team; today's `setTeam` rule). Then **Which project?**: one card per open destination with a
round tick (project; work, "· Additional works" for additional works; a green "You timed in here today" tag on the
time-in match). **Done** closes it.

- Choosing changes the **basket's** destination and team when a basket exists, and is kept on the phone for the next
  basket otherwise (per account).
- C15's default: match today's time-in project to a destination by id when the time-in was on a PC folder (the same
  id as `Destination.projectId`), preferring its **Main Contract** work. The time-in project id comes from the
  server's record (the builder adds its columns to `AttendanceRecord.columns`) or from this phone's own unsent Time
  In; the attendance database is not changed (C23). No match → the last Deliver to used → none.
- Changing the team or project may drop a scope pick or member that no longer fits (today's controller rule). The
  sheet says so first: "Some choices on your items will be cleared: <list>." with **Change it** / **Keep it**.

### 6.5 Item sheet (add or edit)

Slides up over the current screen. Picture tile, name, "<spec> · Tool · Not in the list", and X. In order:

1. **How many?** Big −, the amount (typed or stepped; decimals as today; − stops at 1), the unit, big +. Starts at 1.
2. **When do you need it?** A two-part switch **Normal** / **Urgent** (Urgent turns red). Urgent opens **Why is it
   urgent?** and **Needed by** (C8).
3. **Which part of the work?** only when several scopes fit (C4), with "Not sure? Leave it. The office picks."
4. **Who in the team is it for?** only for C5.
5. **Add photo** (up to 3, today's camera screen; taken photos shown with a remove button) and **Add note**, side by
   side.
6. A red line naming what is missing ("Enter how many.", "Say why it is urgent, or choose Normal.", "Pick the day you
   need it.").
7. **Add to basket · <amount> <unit>** (new) or **Save** (editing).
8. Editing only: **Change the item** (C13), **Add it again as another item** (C11), **Remove** (C12).

Adding shows "<name> is in your basket." The first item added starts the basket draft with the current Deliver to.

### 6.6 Basket

Top bar: back, "Your basket", "<n> items in your basket".

- A red box when fixing a refused request: the English reason for that refusal, and what Fix it opened by itself
  (§6.7 table, C19).
- **Deliver to** card (as on the home page, white, red border when missing).
- One card per item: picture tile, name, sub line, tags (URGENT · by <date>, <n> photos, Note), **Edit** (opens the
  item sheet), and a big − / amount / + row; at 1 the − becomes a bin (C12).
- **Add more items** (dashed): back to the item list.
- **Add a note for the office**: opens the note box.
- **Save for later** (C21): "Saved for later. You'll find it in My requests." The basket empties; the Deliver to choice
  stays.
- **Empty the basket** (red text): "Empty the basket? Everything in it is removed from this phone, photos too." /
  **Empty it** / **Keep it** (today's delete-draft).
- Footer: **Send to the office**, grey until it can send, still tappable: tapping says what is missing ("Choose where
  it goes." and opens Deliver to; "Enter how many for each item."; "Add something to the basket first."). Any other
  `draftIssues` problem shows in plain words above the button and points at the item.

**Sent screen**: a big green check in a soft ring, "Sent to the office!", "The office got your request. You can
follow it in My requests." when it reached the server; a brown clock, "Saved on this phone", "No signal right now. It
sends by itself when there is signal." when still queued. **See my request** (opens §6.7, following the request
when its key changes on landing, C22) and **Back to home**.

### 6.7 My request (tracking)

A full page, "My request", back to the home page.

- **Status card** in the state's colour (green, brown, red, grey): the work and project, then a box with a big icon,
  a title and one line. First match wins:
  - Problems (C9, C20), with the English reason from today's copy table: **refused request** → "There is a problem"
    and a white **Fix it** button (below); **refused change, photo or scope step** → "Something was not saved" and
    **OK** (`dismissFailed`); **line conflict** → "The office is sorting it out", "You don't need to do anything.",
    no button.
  - Waiting for signal · "It sends by itself when there is signal. You don't need to do anything."
  - Cancelled · "This request was cancelled."
  - On hold (any open item held) · "The office buys these when <scope> starts. You don't need to send it again."
  - The office got it / Being arranged / All arranged (by progress) · "Expected delivery: <date>" (C18).
- **Fix it** (C19) does what today's `onEditDraft` does (the items go back into the basket, §6.6), then by reason:

  | Reason | Opens by itself | Items marked |
  |---|---|---|
  | `destinationClosed` | Deliver to | |
  | `notInTeam`, `notTeamLeader`, `badMember` | Deliver to (Who is it for? at its top) | |
  | `badCatalogItem` | nothing | items whose catalogue id is not in the fresh catalogue: red border, "No longer in the list", **Change it** (C13) |
  | `badReference` | nothing | items from Ask again lose their history link (`withoutRef`) and stay |
  | `incomplete`, `badQuantity`, `urgentNeedsReason` | nothing | as `draftIssues` finds them (red border and the plain message) |
  | anything else (including `unexpected` after 10 tries) | nothing | |

- **Tracker** (C17), received: Sent (<date, time>) → The office got it → Being arranged ("<a> of <n> items arranged")
  → Delivery ("Expected <date>"), done when every open item is arranged. Waiting for signal: Saved on this phone →
  Sent ("When there is signal") → The office got it.
- **Items**: one card each: picture tile, name, a coloured status pill, the amount, and **Change** when it can be
  changed. Pill words: Arranged · expected <date> (that item's own earliest portion), Partly arranged, From stock, On hold until <scope> starts, Waiting for the
  office, The office is checking your change, Changing to <n> · waiting for signal, Removed, Cancelled; "· Urgent"
  when urgent.
- **Tapping an item** (only the requester, only where today's Change / Cancel would show): a sheet with name and X,
  "How many do you still need?", big − / amount / +, "If the office already bought some, they will sort it out.",
  **Save** (`changeQuantity`), **I don't need it anymore** (confirm "Remove <name> from the request?" / **Yes, remove
  it** / **Keep it**, then `cancelLine`). The item's photos show in this sheet.
- **Your note**, when there is one.
- **Cancel the whole request** (red text) under today's rule: "Cancel the whole request? Every item still open is
  cancelled. The office is told." / **Cancel the request** / **Keep it**.
- A team member's request (leader view): "<Name>'s request" under the title; no Change, no cancel.

## 7. Words and look

- New strings live in one file, `lib/requests/easy/easy_copy.dart`. No new Tagalog (C6).
- Colours from `WmColors` plus the type-tile tints on the board; font Barlow. Body 15–17 pt, titles 21–24 pt
  extra-bold, main buttons 56–64 px tall, every tap target at least 44 px. Cards white, 20–22 px corners, a soft
  shadow, no hard borders. No mono capital labels.
- Every icon has a word next to it. Nothing is reached only by a swipe or a long press.

## 8. Files

**WorkMate**
- New `lib/requests/easy/`: the Easy home, the type tiles and their icon matching, the item list, the Deliver to,
  item and Write it sheets, the basket, the Sent screen, the tracking page with its change sheet, `easy_copy.dart`.
- New `lib/requests/easy_requests_access.dart`.
- Changed: `lib/app_controller.dart`, `lib/main.dart` (decide and forget, beside OJT), `lib/ui/home_shell.dart` (pick
  the tab's screen, pass the answer to Home's shortcuts), `lib/requests/list/request_openers.dart` (C10), and the
  attendance read if C15 needs the time-in project id.
- Version `0.22.0+1036`.

**Dacs Web**
- New migration (next free number), `js/user-navigator.js`, `docs/DATABASE_SCHEMA.md`.

## 9. Goals, non-goals, anti-goals

- **Goals:** a worker on the Easy look can ask for materials and tools, fix and follow a request with big buttons,
  pictures and plain words; the common case is: tap a type or search, + Add, amount, Add to basket, Send; the office
  decides who gets it.
- **Non-goals:** changing the old look; a Tagalog switch; any other tab; any change to request rules on the server; a
  general per-worker feature switch system; item photos in the catalogue (tiles use icons).
  *Changed 19 Dec 2026 (owner: the materials have no images): items show the office's own photo where there is one
  (migration 0140, WorkMate 0.23.0); the type tiles keep their icons.*
- **Anti-goals** (failure even if it works):
  - the Easy look sends something different from what the old look would send for the same choices;
  - a draft loses a field when opened in the other look;
  - a worker loses a way to do something the old look allows (urgent, photos, notes, scope, member, Request Again,
    two lines of one item, change a listed item, change amount, cancel an item or the request, fix a refused request,
    dismiss a refused change, keep several drafts);
  - a request goes to a project the worker did not see on the basket;
  - the look changes under a worker's hands mid-request.

## 10. Testing

- Unit: `EasyRequestsAccess` online, offline with a saved answer, offline never told, forget at sign-out (mirror the
  OJT tests). Type tiles from a catalogue (top 7, Tools, blank categories, keyword icons). C15's default chain.
  C16's basket choice among several drafts.
- Widget: each card state on the home page and the red card; type tile → list → sheet → basket → queued send; search
  and Write it; Deliver to with and without a team, and its "choices will be cleared" warning; urgent blocked until
  complete; Change the item; Add it again; remove with and without photos; tracking page's change and remove; each
  problem case's words and button; a leader's read-only member request; Home's shortcuts with the switch on.
- Round trip: a draft made in the old look, with member, scope pick, urgent, photos and note, opens as the basket and
  sends with the same `submitPayload`.
- C22's additions: a draft's last-changed time moves on save and on `returnToDrafts`; a sent draft finds its request
  after landing. C21's Save for later. C19's Fix it for each reason. C20's look for a refused change.
- All existing request tests stay green; only the shared fake (`test/requests/request_fakes.dart`) gains C22's
  methods.
- By hand on a phone: one non-techy worker makes a request with the switch on.

## 11. Left to the builder

Widget structure and file split inside `lib/requests/easy/`; how the 6 Ask again items are chosen from history; how
long the Sent screen waits for the sync before showing "Saved on this phone"; the exact tile colours for keywords not
on the board; whether to also re-check the switch when the app returns to the front (never mid-request).
