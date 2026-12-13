# Project Management loading screen (WorkMate look) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Projects grid's hourglass with the dark WorkMate "house builds" loader.

**Architecture:** A self-contained `window.DacsLoader` (`js/dacs-loader.js` + `css/dacs-loader.css`) renders
the panel as one HTML string of SVG and animates it with `requestAnimationFrame`. Its maths is pure
functions (testable in Node); `mount()` only writes attributes. `_pmLoadProjectsList` mounts it into
`#pm-cards-grid` and stops it when the cards or the error replace it.

**Tech Stack:** vanilla JS, inline SVG, CSS; Node `vm` tests (no build step).

**Spec:** `docs/superpowers/specs/2026-12-11-pm-dacs-loader-design.md`

## Global Constraints

- Drawings, stroke widths, timings of reveal and colours copied from WorkMate `lib/ui/wm_build_art.dart`
  and `lib/ui/loading_screen.dart`: night `#1D1B20`, ghost `#2E2C31`, tick off `#3A383D`, paper `#F6F7F4`,
  mint `#EAF2EC`, gold `#C9A86A`, vest `#2F7350`, skin `#E0BE95`, boot `#7C5E2A`, grey `#A9ABA4`.
- Build 1.6 s, hold 0.6 s, repeat. Never delays the cards. Reduced motion = finished drawing, no loop.
- Copy: "Project Management", "DAC'S BUILDING DESIGN SERVICES", "Loading projects…", "PLEASE WAIT", "DAC'S PORTAL".
- No data reads or writes change. Only `admin.html` among the HTML pages.

## Review Focus

- The loop must stop when the panel leaves the page (cards, error, navigating away): `mount` stops itself
  when its root is no longer connected — test pins it (Task 1, "stops by itself").
- A refresh after Save/Delete re-runs the list: a second mount must not leave the first loop running
  (same self-stop; Task 2 checks `stop` is called on every finish).
- Title/status text is written into HTML: it must be escaped (Task 1, "escapes").
- `DacsLoader` missing (script failed to load): the grid falls back to plain "Loading projects…" text,
  never a blank grid or an exception (Task 2).
- Old cached `pm-admin.js`: bump its `?v=` so browsers fetch the new one (Task 2).

---

### Task 1: `DacsLoader` — drawing, maths and animation

**Files:** Create `js/dacs-loader.js`, `css/dacs-loader.css` · Test: `tests/dacs-loader.test.js`

**Interfaces — Produces (`window.DacsLoader`):**
- `html({ title, status, foot }) -> string` — root `<div class="dacs-loader" role="status" aria-live="polite">`;
  animated parts carry `data-dl="<name>"` (`floor d a cs roof roofg b1 b2 hroof door body arm hit bar`).
- `state(seconds) -> { load: 0..1, built: bool, tick: number }` — cycle 2.2 s; `load = easeInOut(s/1.6)`
  (cubic in-out) or 1 once built; `tick = seconds * 20`.
- `pieces(load) -> { floor, d, a, cs, roof, roofDrop, b1, b2, hroof, door }` — WorkMate spans:
  floor `span(p,0,.2)`, d `(.1,.3)`, a `(.3,.25)`, cs `(.4,.4)`, roof `(.7,.25)`, roofDrop
  `(1-span(p,.8,.2))*-10`; house base `span(p,0,.45)` split in halves b1/b2, hroof `(.35,.4)`, door `(.75,.25)`.
- `worker(tick, hammering) -> { angle, lean, hit }` — hammering: `ph=(tick%16)/16`,
  `angle=-45+80*(ph<.72 ? ph/.72 : 1-(ph-.72)/.28)`, `hit=ph<.16`, `lean=ph<.2?-4:0`; idle `{15,0,false}`.
- `tickColor(i, count, load) -> 'on'|'edge'|'off'` — on if `(i+.5)/count<=load`, edge if `i/count<=load`.
- `mount(host, opts) -> { stop() }` — writes `html(opts)` into `host`, paints each frame; stops itself when
  the root is disconnected; reduced motion paints `load 1`, idle, and schedules nothing.

- [ ] Step 1: tests — `state(0)` load 0 not built; `state(0.8).load` 0.5; `state(1.7)` load 1 built;
  `state(2.2).load` 0; `pieces(0.1).floor` 0.5 and `.d` 0; `pieces(1)` all 1, roofDrop 0;
  `worker(0,true)` → -45/-4/true; `worker(8,true).angle` ≈ 10.56, hit false; `worker(8,false)` → 15/0/false;
  `tickColor(0,32,0)` 'edge', `(31,32,1)` 'on', `(10,32,.2)` 'off'; `html()` has the five copy strings,
  32 `data-dl="bar"`, role status, escapes `<b>`; mount with fake DOM: frames set dash offsets and
  stop by themselves when `isConnected` turns false; `stop()` cancels; reduced motion → zero rAF calls.
- [ ] Step 2: `node tests/dacs-loader.test.js` → fails (file missing).
- [ ] Step 3: implement `js/dacs-loader.js` and `css/dacs-loader.css` (panel `grid-column:1/-1`, night
  background, rounded 14px, content column max-width 480px centred, min-height 380px).
- [ ] Step 4: test passes.

### Task 2: Wire into Projects grid

**Files:** Modify `js/pm-admin.js` (`_pmLoadProjectsList`), `admin.html` (link CSS, script tag, remove the
static `🏗️ Loading projects…`, bump `pm-admin.js?v=`), `package.json` test script ·
Test: `tests/pm-projects-load.test.js` (new section C)

**Interfaces — Consumes:** `DacsLoader.mount(host, { title, status, foot }) -> { stop() }`.

- [ ] Step 1: tests — while the projects read is held the grid holds `dacs-loader` and
  "Loading projects…"; after release the cards replace it and `stop` was called once; a failed read shows
  "Error loading projects" and `stop` was called; with no `DacsLoader` the grid shows plain
  "Loading projects…"; `admin.html` links `css/dacs-loader.css`, loads `js/dacs-loader.js`, and no longer
  contains the static `🏗️` placeholder.
- [ ] Step 2: run → fails.
- [ ] Step 3: implement `_pmShowGridLoader(grid) -> { stop() }` in `pm-admin.js` and call it from
  `_pmLoadProjectsList` (stop in `finally`); edit `admin.html`; add the test file to `npm test`.
- [ ] Step 4: `npm test` passes; `node --check` both JS files.
- [ ] Step 5: browser check: open the loader on the live site's page context and look at it.
