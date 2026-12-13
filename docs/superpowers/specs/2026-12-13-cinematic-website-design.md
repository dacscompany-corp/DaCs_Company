# Cinematic website — moving the prototype onto the live public site

Date: 13 Dec 2026 · Status: **approved by the owner, 13 Dec 2026**
Prototype: `tmp/website-cinema-prototype/index.html` (gitignored; private review page, artifact version 1797175975-3d74)

## 1. What and why

The owner wants the whole public website (`index.html`, served at dacs-company.vercel.app) to become the one
cinematic page they reviewed and approved as a prototype on 13 Dec 2026. Today's site is a four-page hash-routed
site (Home, Services, Projects, Book); the new one is a single long page that tells the company's story through its
own project photos and ends in an animated booking form.

The reason is first impressions: the cinematic page shows real finished work in a way the current site does not,
and the new booking form is easier to follow (one question at a time, with a request card that fills in as you go).

**Success:** a visitor on a phone or laptop can scroll the story, open any service, see any project photo whole,
and book a consultation that lands in the admin Appointments list exactly as bookings do today.

## 2. Goals

1. `index.html` becomes the cinematic page, with everything on the agreed list (§4) and nothing else.
2. The booking form **saves real requests** to the `appointments` table with the same columns, the same reference
   code (`DACS-` + first 6 hex of the row id) and the same plain insert as today, so the admin Appointments screen
   needs no change.
3. Old links keep working: `#/`, `#/home`, `#/services`, `#/projects`, `#/book`, `#appointment` land on the
   matching part of the page.
4. Works on phones (375 px) through wide laptops, respects "reduce motion", and never leaves the page stuck behind
   the loading screen.

## 3. Non-goals and anti-goals

- **No reviews / testimonials section and no ★ feedback button.** The owner: there are no real reviews. Admin's
  existing testimonials screen is left alone; the site simply stops showing and collecting them.
- No service-area map, no before/after drag viewer (dropped, owner-approved).
- No change to the `appointments` table, its RLS, migration 0084, or the admin Appointments screen.
- No change to `client.html`, `admin.html`, or any portal page.
- **Anti-goal: a form that looks sent but saved nothing.** A failed save must say so, keep every answer, and let the
  visitor try again — never show the thank-you screen.
- **Anti-goal: a read-back.** `insert(...).select()` or `db.collection().add()` makes Postgres reject the whole public
  insert (RLS gives the public no read). This broke booking once (fixed 2026-10-01).
- No generated or stock imagery: every picture stays a DAC'S project photo; proposal renders stay labelled.

## 4. What the page contains (owner-approved list)

In page order — exactly as in the prototype:

1. Loader → hero (building rising in front of the wordmark) → story → INSIDE mask → drawn-then-built render
   → facts that count up.
2. **Projects reel** (7 projects). Pointing at (or tapping) a photo pops it out whole, with city, scope and the
   turnover note from today's Projects page.
3. **Services**: five big words (Design, Engineer, Build, Interiors, Renovate). Tapping a word opens today's
   Services text — description and "What's included" — with "Book this service", which fills in the form's service.
   Build has four tabs (Vertical, Residential, Ground-Up, Electrical & Plumbing); Renovate has two. **Tapping a
   service's photo pops it out whole** with its project name.
4. Dusk closing scene with Book / Messenger / Call.
5. **How it works** — the three steps from today's site (Book a free consultation → Get your design plan → We build
   it, on time), just above the form.
6. **Booking form** — four steps (Meeting & service → Your project → Schedule → Contact), live request card, done
   screen with the reference code.
7. **FAQ** — today's six questions, word for word.
8. Footer with phone, Messenger, email, office hours and one service-areas line.
9. Always present: header with section links, **Client Portal** button (`client.html`, relative link) and
   Book a consultation; floating **Messenger** button (steps aside while the form is on screen).

## 5. Constraints (from the project)

- Plain HTML + vanilla JS, no build step; Vercel serves the repo root as static files (`vercel.json`).
- Public saves are a plain `sb.from('appointments').insert(row)` with **no read-back**; `tests/booking.test.js`
  fences it.
- `js/booking.js` is also loaded by `admin.html`, which uses its pure helpers (`refCode`, `meetingLabel`,
  `formatPreferred`, …). Those must keep their names and behaviour.
- Dates are built from local parts, never `toISOString().slice(0,10)` (PH is UTC+8).
- Errors self-report to `client_errors` through `_dacsReportError` in `js/supabase-config.js`.
- CI syntax-checks every `.js` file and runs `npm test`; both must stay green.

## 6. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | New `index.html` from the prototype's markup, its CSS and JS moved into their own files (`css/home.css`, `js/home.js`), photos into `assets/images/home/`. `js/booking.js` keeps the rules and the save; the new form calls them. Retire `css/styles.css`, `js/script.js`, `js/site-widgets.js` (only `index.html` uses them). | Most work up front, but each piece lives in one place, CI syntax-checks the JS, and the save stays fenced by the existing tests. |
| B | Paste the prototype as one 145 KB `index.html` with everything inline, and add the save to it. | Quickest, but CI cannot syntax-check inline script, the save would leave `booking.js` (and its fence), and every later edit is in one huge file. |
| C | Keep the four-page site and only swap the Home page. | Ruled out: the owner chose the whole site as one page. |

The owner handed the "how" to Claude; **A is Claude's call.**

## 7. The design (approach A)

### 7.1 Files

| File | Change |
|---|---|
| `index.html` | Replaced by the prototype's markup. Prototype-only text removed (the "prototype for review" footer line, the `claude:search` meta, "Prototype: nothing was sent"). Keeps today's `<title>` and meta description. Client Portal link becomes relative `client.html`. Loads, in order: supabase-js (CDN), `js/supabase-config.js`, `js/booking.js`, `js/home.js`. |
| `css/home.css` | New: the prototype's `<style>` block, unchanged (it has no image paths; photos are referenced from the markup and the script only). The tiny head script that sets the `js` / `motion` / `is-loading` classes stays inline in `index.html`, so the first paint is right. |
| `js/home.js` | New: the prototype's main script (scenes, reel and pop-out, services, FAQ, old-link jumps, Messenger button, form screens). Pure helpers it needs in tests (the old-link map) are exported when loaded in Node, like `booking.js` does. |
| `assets/images/home/` | New: the prototype's 18 photos and cut-out layers (2.1 MB). |
| `js/booking.js` | Keeps every pure helper and `api` export. **Gains** `ERR_SAVE`, `bookingWindow` and `uuid` in its exports, and a DOM-free `submitRequest(b)` that builds the row with `buildRow`, does the plain insert, reports failures with `_dacsReportError`, and returns the reference code (throws on failure). **Loses** the old wizard's screen code (`#bookWizard`, `render`, `dacsStartBooking`), which no page will have. |
| `css/styles.css`, `js/script.js`, `js/site-widgets.js` | Deleted (only `index.html` loaded them). |
| `tests/booking.test.js` | Router tests re-pointed at the new old-link map; the site-widgets feedback fence removed with the file; the script-order test updated to the new order; the `dacsStartBooking` check goes with the old wizard; **new** tests for `submitRequest` with a fake `sb` (insert called once with the `buildRow` row, never `.select`, failure throws and reports). The 0084, admin and no-read-back fences stay as they are. |
| `docs/ARCHITECTURE.md` | Public-site row updated (`home.js` + `booking.js`; no testimonials). |

### 7.2 The booking form, wired for real

- The form's screens stay the prototype's. Its **rules come from `booking.js`**: calendar days from `isBookable` /
  `canShowMonth` / `dateKey`, step checks from `validateStep`, the row from `buildRow`, the code from `refCode`. The
  prototype's own copies of these are removed, so the site and admin cannot drift.
- The form builds its choices from `booking.js`'s own lists (`MEETINGS`, `PROPERTIES`, `BUDGETS`, `LOCS`, `TIMES`);
  only the icons live in `home.js`. The prototype's choice lists already match them word for word (meetings; today's 9 service ids plus
  `consultation`; properties, budgets, locations, times; the answer keys match `EMPTY`). The build checks this with a test.
- **Send:** the button shows "Sending…" and is locked (no double send) → `submitRequest` →
  - success: the done screen with the real reference code, the visitor's first name, and "We'll confirm … within 24
    hours by email at … or by phone at …". "Start a new request" resets the form.
  - failure: stay on step 4 with every answer kept, show *"Sorry, we couldn't send your request. Please try again or
    message us on Messenger."* (today's wording), unlock the button. The failure is reported to `client_errors`.
  - `sb` missing (CDN blocked): the same failure message, no fake success.
- The done screen no longer says "Prototype: nothing was sent".

### 7.3 Safety and reach

- **Never stuck on the loader:** a short inline script removes the loading state after 9 seconds whatever
  happens, on top of the prototype's own 7-second photo timeout. If `home.js` fails to load, the page is readable.
- Reduce-motion visitors get the static version (prototype already does this).
- Old links: handled on load and on hash change (prototype's `oldLink()`), e.g. `/#/book` → the form.

## 8. How it will be checked

1. `npm test` and `node --check` on every changed `.js` file — green.
2. In the browser (local static server), laptop 1280 and 1024, tablet 700, phone 375: every scene, project and
   service pop-outs, service panels and tabs, "Book this service", FAQ, old links, no sideways scroll, no console
   errors.
3. **The real save:** with the save pointed at a stand-in (the browser's `sb` swapped for a fake), check that the
   row sent is exactly `buildRow`'s and that the done screen shows its code; force a failure and check the message
   and the kept answers. **Nothing reaches the real Appointments list** (owner decision, §10).

## 9. Left to the builder

Calls Claude made (the owner can overrule any): delete the three old files rather than keep them unused (git keeps
them; rolling back is one revert); a 9-second loader safety; the `uuid()` helper moves into the pure part of
`booking.js` so `submitRequest` needs no screen.


- Exact split of the prototype's script into `home.js` sections; keep the prototype's behaviour, not its comments
  about being a prototype.
- Image file names inside `assets/images/home/` (keep the prototype's names).
- Whether `supabase-js` loads with `defer` (it may, as long as `booking.js` and `home.js` load after it).

## 10. Owner decisions

- Whole site becomes the one cinematic page; agreed list in §4 (owner, 13 Dec 2026).
- No reviews section (owner, 13 Dec 2026).
- Service photos pop out on tap (owner, 13 Dec 2026).
- **Testing the save: stand-in only.** No real test booking reaches the live Appointments list (owner, 13 Dec 2026).
- Design approved by the owner, 13 Dec 2026.

## 11. Rollout

Nothing goes live until the owner commits and pushes (owner commits manually). Vercel deploys on push; rolling back
is reverting that one commit, which brings back the four-page site and its files.
