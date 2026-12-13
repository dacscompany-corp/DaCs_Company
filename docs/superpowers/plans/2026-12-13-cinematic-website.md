# Cinematic Website Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the four-page public site (`index.html`) with the approved one-page cinematic site, and give its
booking form the real appointment save.

**Architecture:** The prototype (`tmp/website-cinema-prototype/index.html`) is split into `index.html` (markup),
`css/home.css` (its style block) and `js/home.js` (its script), with its photos in `assets/images/home/`. All
booking rules and the save stay in `js/booking.js`, which gains a DOM-free `submitRequest()`; `home.js` only draws
the form and calls it. The old site's own files are deleted.

**Tech Stack:** Plain HTML + vanilla JS, no build step; supabase-js v2 from the CDN; zero-dependency Node test
`tests/booking.test.js` (`process.env.TZ = 'Asia/Manila'`).

**Spec:** `docs/superpowers/specs/2026-12-13-cinematic-website-design.md` (approved 13 Dec 2026)

## Global Constraints

- Never run `npm run build`. No new dependencies, no bundler.
- The public save is a plain `.from('appointments').insert(row)` — **never** `.select(`, `.add(` or
  `collection('appointments')` (RLS rejects a read-back).
- Reference code: `'DACS-' + first 6 hex of the row id, upper case` — `refCode(id)` in `booking.js`, unchanged.
- Date keys from local parts only, never `toISOString().slice(0,10)`.
- Failure message, verbatim: `Sorry, we couldn't send your request. Please try again or message us on Messenger.`
- Keep today's `<title>DAC's Building Design Services</title>` and meta description verbatim.
- Client Portal link is the relative `client.html`.
- Do not touch `admin.html`, `client.html`, `js/admin.js`, the `appointments` table or any migration.
- **Stand-in only:** no check may create a real row in `appointments` (owner decision 13 Dec 2026).
- **No commits.** The owner commits manually; each task ends with tests green and the files listed for them.
- Keep every photo's alt text and render labels as in the prototype (real DAC'S photos; renders labelled).

## Review Focus

1. **Double send** — Enter pressed twice, or a double tap on "Send my request": exactly one insert. (Task 4, step 3)
2. **Save fails or supabase-js never loaded** — the visitor keeps every answer, sees the failure message, can retry;
   never the thank-you screen. (Task 1 tests; Task 4, step 4)
3. **Loader never lifts** because `home.js` threw or a photo hung — the page must become usable by 9 s.
   (Task 2 test `index.html lifts the loader by itself`; Task 4, step 6)
4. **Old deep links** like `#/services/vertical-construction` or `#/book?x=1` land on the right section; normal
   anchors (`#faq`) are left alone. (Task 2 `oldLinkTarget` test)
5. **Answers with `<`, `>`, quotes** (name, notes) show as plain text on the request card and done screen.
   (Task 4, step 5)

---

### Task 1: `booking.js` becomes the save engine

**Files:**
- Modify: `js/booking.js` (pure part: add `uuid`, `submitRequest`, exports; delete the whole
  `if (typeof document !== 'undefined') { … }` wizard block, lines ~133–322)
- Test: `tests/booking.test.js` (section I additions, async runner, section V fence)

**Interfaces:**
- Produces (all on `module.exports` in Node and `window.DacsBooking` in the browser, next to the existing exports):
  - `ERR_SAVE: string` — the failure message from Global Constraints.
  - `bookingWindow(today: Date) -> { min: Date, max: Date }` — the existing function, now exported.
  - `uuid() -> string` — moved from the deleted block; v4 uuid via `crypto.randomUUID` or `getRandomValues`.
  - `submitRequest(b: object, client?: object) -> Promise<{ id: string, ref: string }>` —
    `client` defaults to the global `sb` when it exists. Rejects (and does no insert) when `validateStep(1..4, b)`
    returns a message or when there is no client. Otherwise one `client.from('appointments').insert(buildRow(id, b))`;
    a returned `error` or a thrown error rejects. Every rejection after validation calls
    `_dacsReportError('error', 'Appointment submit failed: ' + message, 'js/booking.js', 0, 0, stack)` when that
    global exists. Resolves `{ id, ref: refCode(id) }`.
- `root.dacsStartBooking` and the `#bookWizard` screen code are gone.

- [ ] **Step 1: Make the test runner async-capable.** Add `const pending = [];` and
  `function testAsync(name, fn) { pending.push(Promise.resolve().then(fn).then(() => { passed++; console.log('  ok  ' + name); }, (e) => { failed++; failures.push(name + ' — ' + e.message); console.log('  FAIL ' + name + '\n       ' + e.message); })); }`
  and move the summary + `process.exit(1)` at the end into `Promise.all(pending).then(() => { … })`.

- [ ] **Step 2: Write the failing tests** in section I, using this fake:

```js
function fakeClient(result) {
  const calls = { from: [], insert: [], select: 0 };
  return { calls, from(t) { calls.from.push(t); return { insert(row) { calls.insert.push(row);
    const p = Promise.resolve(result || { error: null }); p.select = () => { calls.select++; return p; }; return p; } }; } };
}
const FULL = { meeting: 'site', service: 'interior-design', property: 'House', budget: '₱1M – ₱3M',
  location: ' Quezon City ', details: '', date: '2026-10-05', time: '9:00 AM', name: ' Ana Cruz ',
  email: 'ana@example.com', phone: '+63 917 123 4567' };
```

  - `testAsync('submitRequest: one plain insert of buildRow, returns the ref')` — `const c = fakeClient(); const r = await B.submitRequest(FULL, c);`
    `eq(c.calls.from, ['appointments']); eq(c.calls.insert.length, 1); eq(c.calls.insert[0], B.buildRow(r.id, FULL)); eq(c.calls.select, 0); eq(r.ref, B.refCode(r.id)); ok(/^[0-9a-f-]{36}$/.test(r.id));`
  - `testAsync('submitRequest: a refused insert rejects and is reported')` — set `global._dacsReportError = (...a) => seen.push(a)`;
    `fakeClient({ error: { message: 'new row violates row-level security' } })`; expect rejection;
    `eq(seen.length, 1); eq(seen[0][2], 'js/booking.js');` then `delete global._dacsReportError`.
  - `testAsync('submitRequest: no client rejects, never a fake success')` — `B.submitRequest(FULL, null)` with no
    global `sb` rejects.
  - `testAsync('submitRequest: an incomplete request never reaches the database')` — `Object.assign({}, FULL, { email: 'ana@' })`
    rejects and `c.calls.insert.length === 0`.
  - `test('exports ERR_SAVE, bookingWindow and uuid')` — `eq(B.ERR_SAVE, "Sorry, we couldn't send your request. Please try again or message us on Messenger.")`,
    `eq(B.dateKey(B.bookingWindow(TODAY).min), '2026-10-02')`, `ok(B.uuid() !== B.uuid())`.

- [ ] **Step 3: Update the section V fence** `booking.js inserts appointments … never reads back`: regex becomes
  `/\.from\('appointments'\)\.insert\(/`; keep the `.select(`, `collection('appointments')` and
  `_dacsReportError(` checks; replace the `dacsStartBooking` line with
  `ok(!/getElementById|querySelector/.test(src), 'booking.js has no screen code')`.

- [ ] **Step 4: Run `node tests/booking.test.js`** — Expected: the new `submitRequest` / exports tests and the
  fence FAIL (`B.submitRequest is not a function`, screen code present).

- [ ] **Step 5: Implement** the Interfaces above in `js/booking.js`; delete the wizard block. Keep the header
  comment's no-read-back paragraph; reword its first line to "BOOKING (index.html booking form + admin.html)".

- [ ] **Step 6: Run `node tests/booking.test.js` and `node --check js/booking.js`** — Expected: all pass (the old
  page's own tests still pass: `index.html` and `js/script.js` are replaced only in Task 2).

---

### Task 2: The new page (markup, style, script, photos) replaces the old site

**Files:**
- Replace: `index.html`
- Create: `css/home.css`, `js/home.js`, `assets/images/home/` (copy all 18 files from `tmp/website-cinema-prototype/img/`)
- Delete: `css/styles.css`, `js/script.js`, `js/site-widgets.js`
- Modify: `docs/ARCHITECTURE.md:19`
- Test: `tests/booking.test.js` (section IV rewritten; section V site-widgets test and the old `index.html` test replaced)

**Interfaces:**
- Consumes: nothing from Task 1 yet (the form keeps the prototype's behaviour until Task 3).
- Produces: `js/home.js` is `(function (root) { … })(typeof window !== 'undefined' ? window : this);`. Its first
  part is pure and, under Node (`typeof module !== 'undefined' && module.exports`), exports and returns:
  - `oldLinkTarget(hash: string) -> 'top' | 'services' | 'work' | 'consult' | null` — `null` means "not an old
    four-page link, leave it alone". Old links are `#/…` and `#appointment`; the first path part maps through
    `{ '': 'top', home: 'top', services: 'services', projects: 'work', book: 'consult', appointment: 'consult' }`,
    anything else `'top'`.
  - `BOOKING_SERVICES` — the prototype's grouped service list (`[group, [[id, title, blurb], …]]`), hoisted out of
    the booking section unchanged.
  - `BOOKING_SERVICE_IDS: string[]` — its ids, flattened.
  The browser part is the rest of the prototype script; `oldLink()` uses `oldLinkTarget`.

- [ ] **Step 1: Write the failing tests.** Hoist the formatService test's `v2` array to a top-level
  `const V2_SERVICES` (same 10 ids) and use it there. Replace section IV with `const HOME = require('../js/home.js');` and:
  - `test('oldLinkTarget: old four-page links land on their section')` —
    `'#/'→'top'`, `'#/home'→'top'`, `'#/services'→'services'`, `'#/projects'→'work'`, `'#/book'→'consult'`,
    `'#appointment'→'consult'`, `'#/studio'→'top'`, `'#/services/vertical-construction'→'services'`,
    `'#/book?x=1'→'consult'`, `''→null`, `'#faq'→null`, `'#consult'→null`.
  - `test('home.js books the same service ids admin labels')` —
    `eq(HOME.BOOKING_SERVICE_IDS.slice().sort(), V2_SERVICES.slice().sort())`.
  Replace the `site-widgets.js` and `index.html has no Studio page…` tests with:
  - `test('index.html loads supabase-js → supabase-config → booking → home, and nothing old')` — the four
    `src=` positions exist and increase in that order (`cdn.jsdelivr.net/npm/@supabase/supabase-js@2`,
    `js/supabase-config.js`, `js/booking.js`, `js/home.js`); `href="css/home.css"` present; no `css/styles.css`,
    `js/script.js`, `js/site-widgets.js`; those three files do not exist on disk.
  - `test('index.html keeps the title, description and Client Portal link')` — exact `<title>` and description
    from Global Constraints; `href="client.html"`; no `dacs-company.vercel.app`.
  - `test('no prototype wording ships')` — `/prototype|claude:search|nothing was sent/i` matches none of
    `index.html`, `css/home.css`, `js/home.js`.
  - `test('every home photo the page names exists')` — every `assets/images/home/<file>` found in `index.html` and
    `js/home.js` exists on disk; neither file contains `"img/` or `'img/`.
  - `test('index.html lifts the loader by itself')` — the inline head script contains a `setTimeout` that removes
    `is-loading`, with a delay of `9000`.

- [ ] **Step 2: Run `node tests/booking.test.js`** — Expected: the new section IV/V tests FAIL (`Cannot find module '../js/home.js'`).

- [ ] **Step 3: Build the files.**
  - `css/home.css`: the prototype's `<style>` contents (lines 17–668), minus the opening "Prototype for review…"
    comment.
  - `index.html`: the prototype document with the `<style>` replaced by `<link rel="stylesheet" href="css/home.css">`,
    the `claude:search` meta removed, title/description from today's `index.html`, the inline head script kept and
    given `setTimeout(function () { document.documentElement.classList.remove('is-loading'); }, 9000);`,
    `img/` → `assets/images/home/`, the portal href → `client.html`, the footer small print →
    `&copy; 2026 DAC'S Building Design Services. Every picture is a DAC'S project; proposal renders are labelled.`,
    and the closing `<script>` block replaced by the four script tags (supabase-js with no `defer`, as today).
  - `js/home.js`: the prototype script reshaped as in Interfaces; `PRE` paths → `assets/images/home/`; comments
    that say "prototype" reworded.
  - Delete the three old files; ARCHITECTURE row 19 →
    `| index.html | Public | home.js, booking.js | One-page cinematic site; booking form saves appointments (plain insert, no read-back) |`.

- [ ] **Step 4: Run `node tests/booking.test.js`, `node --check js/home.js`, `npm test`** — Expected: all pass;
  `npm test` green.

---

### Task 3: The booking form uses `booking.js` for its rules and the real save

**Files:**
- Modify: `js/home.js` (booking section), `index.html` (done screen)
- Test: `tests/booking.test.js` (section IV)

**Interfaces:**
- Consumes: `DacsBooking.{MEETINGS, PROPERTIES, BUDGETS, LOCS, TIMES, dateKey, parseDateKey, isBookable,
  canShowMonth, bookingWindow, validateStep, formatPreferred, submitRequest, ERR_SAVE}` (Task 1);
  `BOOKING_SERVICES` (Task 2).

- [ ] **Step 1: Write the failing tests** (on `jsCode(read('js/home.js'))`):
  - `test('home.js sends through DacsBooking.submitRequest and never fakes a reference')` —
    `/DacsBooking\.submitRequest\(/` present; no `getRandomValues`, no `.from(`, no `insert(`; `index.html` has no
    `class="proto`.
  - `test('home.js takes the calendar, checks and choices from booking.js')` — present:
    `DacsBooking.isBookable(`, `DacsBooking.canShowMonth(`, `DacsBooking.validateStep(`,
    `DacsBooking.formatPreferred(`, `DacsBooking.BUDGETS`, `DacsBooking.LOCS`, `DacsBooking.TIMES`,
    `DacsBooking.MEETINGS`, `DacsBooking.PROPERTIES`; absent: `function bkWindow`, `const BUDGETS = [`,
    `const LOCS = [`, `toISOString`.

- [ ] **Step 2: Run `node tests/booking.test.js`** — Expected: both FAIL.

- [ ] **Step 3: Implement in `home.js`'s booking section.**
  - Choices: meetings from `MEETINGS` (`id`, `label`, `sub`) with the prototype's icons in a map by id; properties
    from `PROPERTIES` with icons by label; `BUDGETS`, `LOCS` as they are; time groups
    `[['Morning', TIMES.filter(t => / AM$/.test(t))], ['Afternoon', TIMES.filter(t => / PM$/.test(t))]]`.
  - Calendar: `dkey`/`pkey`/`bookable`/`canShow`/`bkWindow` replaced by `dateKey`, `parseDateKey`,
    `isBookable(d, new Date())`, `canShowMonth(y, m, new Date())`, first month from `bookingWindow(new Date()).min`;
    `sched()` is `formatPreferred(B.date, B.time)`.
  - A step moves on only when the prototype's field checks pass **and** `validateStep(step, B)` returns `''`; a
    message from it shows where the prototype shows its own hint.
  - `send()`: keeps `busy` + "Sending…"; calls `DacsBooking.submitRequest(B)`; on success fills `#bkRef` with
    `'Reference ' + ref` and goes to the done screen as before; on failure stays on step 4 with all answers, shows
    `ERR_SAVE` in a `role="alert"` line under the step, restores the button label, clears `busy`.
  - `index.html`: delete the done screen's `<p class="proto …">` line.

- [ ] **Step 4: Run `node tests/booking.test.js`, `node --check js/home.js`, `npm test`** — Expected: all pass.

---

### Task 4: Browser check with a stand-in save

**Files:** none changed unless a check fails (fix in the owning task's file, re-run its tests).

Serve the repo with the existing `dacs-web-static` preview (python http.server 8765) and open
`http://localhost:8765/index.html`. **Before any send**, install the stand-in in the page:
`window.__sent = []; window.__fail = false; sb.from = (t) => ({ insert: (row) => { __sent.push({ t, row }); return Promise.resolve(__fail ? { error: { message: 'stand-in refusal' } } : { error: null }); } });`

- [ ] **Step 1: Look at every part at 1280×800, 1024×768, 700×900, 375×812** — hero → FAQ → footer render;
  project and service photos pop out whole; service panels and tabs open; "Book this service" fills the service;
  `document.documentElement.scrollWidth === innerWidth`; `read_console_messages` shows no errors.
- [ ] **Step 2: Old links** — load `#/book`, `#/services`, `#/projects`, `#appointment`: each lands on its section
  and the address bar shows `#consult` / `#services` / `#work`.
- [ ] **Step 3: Book through the stand-in** — fill all four steps, press Enter twice fast on step 4. Expected:
  `__sent.length === 1`, `__sent[0].t === 'appointments'`, `__sent[0].row` equals
  `DacsBooking.buildRow(__sent[0].row.id, <answers>)`, the done screen shows `'Reference ' + DacsBooking.refCode(__sent[0].row.id)`.
- [ ] **Step 4: Forced failure** — "Start a new request", set `__fail = true`, book again. Expected: still on step
  4, every answer still filled, the `ERR_SAVE` line visible, button reads "Send my request" again; set
  `__fail = false`, press it again → done screen.
- [ ] **Step 5: Odd answers** — name `<b>Ana</b> "Q"`, note `<img src=x>`: the request card and done screen show the
  characters as text (no bold, no image).
- [ ] **Step 6: Loader safety** — with the page's request for `js/home.js` blocked (or `home.js` temporarily
  renamed), reload: by 9 s `html` no longer has `is-loading` and the page scrolls. Restore the file.
- [ ] **Step 7: No real row** — `read_network_requests` with `urlPattern: 'rest/v1/appointments'` lists nothing.
- [ ] **Step 8: Reset the viewport (preset desktop) and run `npm test` one last time** — Expected: green.
