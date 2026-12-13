# Project Management loading screen: the WorkMate "house builds" look (design)

Date: 11 Dec 2026 · Size: small change · Status: awaiting owner approval

## Why

Project Management → Projects shows an hourglass emoji and "Loading projects…" while the cards load.
The owner wants the loading to look like DAC's own: the WorkMate start-up screen, where the DAC'S logo
draws itself, a house builds line by line while a worker hammers, and a row of ticks fills.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Light version inside the page (logo + green ticks on the page's light background) | Matches the office screens; less like the phone |
| **B (picked by the owner)** | **Dark panel like WorkMate** (night background, logo, house + worker, ticks, "Please wait") | Closest to WorkMate; a dark block on a light page |
| C | Grey placeholder cards / small spinner | Generic, not DAC's |

## Design

- **Where:** the Projects grid only, in place of the hourglass. A rounded dark panel the width of the
  grid (about 360 px tall), not a full-page cover. Inside a project the tabs keep their "Loading…" text.
- **What it shows, top to bottom (as WorkMate's `lib/ui/loading_screen.dart`):** the DAC'S logo drawing
  itself (light lines, gold floor and roof); the house mark building (base, roof, gold door) with the
  worker hammering at its right; "Project Management"; "DAC'S BUILDING DESIGN SERVICES" in gold;
  "Loading projects…"; the tick bar (32 ticks, every fourth tall, gold leading tick); "PLEASE WAIT" ·
  "DAC'S PORTAL" in small mono capitals.
- **Same drawings and colours** as WorkMate's `lib/ui/wm_build_art.dart` (paths, stroke widths, night
  `#1D1B20`, ghost `#2E2C31`, paper `#F6F7F4`, mint `#EAF2EC`, gold `#C9A86A`), redrawn as SVG.
- **Timing:** one build takes 1.6 s, holds 0.6 s, then repeats (WorkMate: 3.6 s + 1.4 s). It never makes
  the page wait: the cards replace it the moment they are ready (about half a second now), and its
  animation loop stops then.
- **Reduced motion:** on a computer set to reduce motion it shows the finished drawing, standing still.
- **Errors unchanged:** a failed load still says "Error loading projects: …".

## Builder's calls (Claude)

- A small reusable piece, `js/dacs-loader.js` (+ `css/dacs-loader.css`), loaded by `admin.html`, so other
  screens can use it later. Only `admin.html` changes; the client/partner portals do not show this screen.
- The static placeholder in `admin.html` (`🏗️ Loading projects…`) is removed so it cannot flash first.
- Tests: the loader shows while the projects load, is replaced by the cards (or the error), its loop
  stops, and reduced motion draws it finished.
- Outside the money model: no data, reads or writes change.
