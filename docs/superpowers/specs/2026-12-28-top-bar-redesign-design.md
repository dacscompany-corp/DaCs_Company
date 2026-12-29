# Office portal top bar: one clean bar

**Date:** 28 Dec 2026 · **Status:** layout A approved by the owner 28 Dec 2026 ("Build A"), built the same day; second version (greener open section, page row under the sections) approved by the owner the same day.
**Drawings:** the owner's design canvas "DAC's Portal top bar" (A, B and C, each clickable).

## Why

The owner asked for a modern layout. On the owner's screen (about 1520 px wide: 1900 px at 125% scaling) the ten sections
only just fitted; the new year button took the last space, so "Users" was cut off and a grey scrollbar showed.

## Approaches

| | What | Trade-off |
|---|---|---|
| **A · One clean bar (picked)** | All ten sections in one bar; email and Log out move into a round account button | Smaller windows fold the last sections into **More** |
| B · Side menu | Sections on the left with icons | Narrows the wide tables; Requests has 11 pages. The portal had a side menu before |
| C · Green bar, four groups | Projects, On site, Materials, Office | Two clicks to change section |

## What is built

- **Sections:** the open one is white on a rich green (`#247A4E` to `#1A5C3A`), its red count turned white; a hovered one is pale green.
  The green shape stretches towards the clicked section and settles on it: its front edge takes .26s, its back edge .5s, both ways.
  (Owner, 28 Dec 2026: the first version's pale green and stiff slide needed improving.) No scrollbar, ever. Sections that do not fit fold into **More**, in order;
  the open section always stays in the bar (`_fitPlan`, `js/admin.js`). More's red number is the sum of the counts folded in it,
  so a "needs you" count is never hidden.
- **Pages of a section:** they start under the first section, not in the corner under the logo (owner, 28 Dec 2026). Plain words, the open one underlined in green, the same in every section (Attendance, Requests and
  Work Plan already looked close to this). They wrap on a computer and swipe sideways on a phone.
- **Account button:** the first letter of the email. Opens "Signed in as …" and **Log out** (still asks to confirm).
  A supervisor keeps it, as before.
- **Year button:** white and quiet beside the bell; yellow in a past year and grey where the year changes nothing, as before.
- **Phones (760 px and under):** one button shows the open section and opens the full list with icons and counts.

## Not changed

Which sections and pages each account sees (`_visibleNav`), where a click goes, the counts, the page under the bar (it stays white),
the client and partner portals, WorkMate and `attendance.html`. No data, money or database change.

## Files

`css/top-bar.css` holds every rule of the bar, linked last; the old rules were removed from `admin-renovation.css`,
`admin-mobile.css`, `pm-admin.css` and `split-view.css`. Markup in `admin.html`, behaviour in `js/admin.js`
(PORTAL CHROME), the year button in `js/year-view.js`. Test: `tests/top-bar.test.js`.
