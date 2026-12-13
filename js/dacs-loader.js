// ════════════════════════════════════════════════════════════════════
// DAC'S loading screen — "the house builds as the page loads"
// ════════════════════════════════════════════════════════════════════
// Ported from WorkMate's start-up screen (Dacs WorkMate: lib/ui/loading_screen.dart
// and lib/ui/wm_build_art.dart): the DAC'S logo draws itself, the house mark
// builds while the worker hammers, and a tick bar fills. Same paths, stroke
// widths, colours and build order; redrawn as SVG.
//
// It shows no percentage: a load has no measurable progress, so the drawing
// simply loops (build 1.6 s, hold 0.6 s) for as long as the load takes, and the
// caller replaces it the moment the data is ready. It never delays anything.
//
//   const loader = DacsLoader.mount(el, { title, status, foot });
//   …            loader.stop();   // also stops by itself once el's content is replaced
//
// Spec: docs/superpowers/specs/2026-12-11-pm-dacs-loader-design.md
(function (w) {
    'use strict';

    const C = {
        night: '#1D1B20', ghost: '#2E2C31', tickOff: '#3A383D', paper: '#F6F7F4', mint: '#EAF2EC',
        gold: '#C9A86A', vest: '#2F7350', skin: '#E0BE95', boot: '#7C5E2A', grey: '#A9ABA4',
    };
    const BUILD = 1.6, HOLD = 0.6, TICKS = 32;

    // ── The pure maths (unit-tested in tests/dacs-loader.test.js) ──────
    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    // Exactly 1 once past the end, so float error never leaves a piece a hair short.
    const span = (p, from, length) => (p >= from + length ? 1 : clamp01((p - from) / length));
    // Flutter's Curves.easeInOut, close enough: a cubic in-out.
    const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    function state(seconds) {
        const s = seconds % (BUILD + HOLD);
        const built = s >= BUILD;
        return { load: built ? 1 : easeInOut(s / BUILD), built, tick: seconds * 20 };
    }

    // How much of each stroke is drawn at `load` (0..1), in WorkMate's order.
    function pieces(load) {
        const base = span(load, 0, 0.45);
        return {
            floor: span(load, 0, 0.2), d: span(load, 0.1, 0.3), a: span(load, 0.3, 0.25),
            cs: span(load, 0.4, 0.4), roof: span(load, 0.7, 0.25), roofDrop: (1 - span(load, 0.8, 0.2)) * -10,
            // The house base is two strokes of equal length, drawn one after the other.
            b1: span(base, 0, 0.5), b2: span(base, 0.5, 0.5),
            hroof: span(load, 0.35, 0.4), door: span(load, 0.75, 0.25),
        };
    }

    // The worker's hammer arm (degrees), lean into the swing, and the strike marks.
    // `tick` counts twentieths of a second; a swing takes sixteen of them.
    function worker(tick, hammering) {
        if (!hammering) return { angle: 15, lean: 0, hit: false };
        const ph = (tick % 16) / 16;
        return {
            angle: -45 + 80 * (ph < 0.72 ? ph / 0.72 : 1 - (ph - 0.72) / 0.28),
            lean: ph < 0.2 ? -4 : 0,
            hit: ph < 0.16,
        };
    }

    function tickColor(i, count, load) {
        if ((i + 0.5) / count <= load) return 'on';
        if (i / count <= load) return 'edge';
        return 'off';
    }

    // ── The drawing ─────────────────────────────────────────────────────
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    // DAC'S logo (286 × 164, drawn from y = 8) and the WorkMate house mark (100 × 100).
    const LOGO = {
        floor: 'M80 153L80 164L220 164L220 153',
        d: 'M80 72L80 141L24 141A16 16 0 0 1 8 125L8 123A16 16 0 0 1 24 107L80 107',
        a: 'M94 141L118 72L142 141',
        cs: 'M196 107L174 107A17 17 0 0 0 174 141L258 141A17 17 0 0 0 258 107L219 107A17.5 17.5 0 0 1 219 72L268 72',
        roof: 'M80 61L80 48L150 16L220 48L220 61',
    };
    const HOUSE = {
        roof: 'M14 42L14 36L50 12L86 36L86 42',
        b1: 'M14 60L14 86L38 86',
        b2: 'M62 86L86 86L86 60',
        door: 'M40 86L40 64L60 64L60 86',
    };

    const line = (d, color, width, extra = '') =>
        `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
    // A stroke that draws itself: dashed to its own length (pathLength 1), hidden until it begins.
    const reveal = (name, d, color, width) =>
        line(d, color, width, ` data-dl="${name}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" style="opacity:0"`);

    function logoSvg() {
        const ghosts = Object.values(LOGO).map((d) => line(d, C.ghost, 9)).join('');
        return `<svg class="dl-logo" viewBox="0 6 286 166" aria-hidden="true" focusable="false">${ghosts}`
            + reveal('floor', LOGO.floor, C.gold, 9) + reveal('d', LOGO.d, C.paper, 9)
            + reveal('a', LOGO.a, C.paper, 9) + reveal('cs', LOGO.cs, C.paper, 9)
            + `<g data-dl="roofg">${reveal('roof', LOGO.roof, C.gold, 9)}</g></svg>`;
    }

    function workerSvg() {
        // WorkerPainter, idle-on-dark colours: light shirt, grey trousers.
        const stroke = (d, color, width, cap = 'round') =>
            `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="${cap}" stroke-linejoin="round"/>`;
        return '<g transform="translate(136 29) scale(1.2)">'
            + stroke('M37 64L33 89M43 64L49 89', C.grey, 9)                       // legs
            + stroke('M35 94L27 94M51 94L43 94', C.boot, 6.5)                     // boots
            + '<g data-dl="body">'
            +   stroke('M45 41L51 56', C.paper, 6.5)                              // free arm
            +   `<circle cx="51.5" cy="58" r="3.6" fill="${C.skin}"/>`
            +   `<rect x="31" y="34" width="17" height="33" rx="6.5" fill="${C.vest}"/>`
            +   stroke('M31.5 49L47.5 49', C.gold, 2.6, 'butt') + stroke('M31.5 56L47.5 56', C.gold, 2.6, 'butt')
            +   `<rect x="35.5" y="29" width="6" height="7" fill="${C.skin}"/>`     // neck
            +   `<circle cx="38" cy="24.5" r="7.8" fill="${C.skin}"/>`             // head
            +   `<path d="M28.5 22.5A9.8 9.8 0 0 1 48.1 22.5Z" fill="${C.gold}"/>` // hard hat
            +   stroke('M24.5 22.5L49 22.5', C.gold, 3.6)                         // brim
            +   '<g data-dl="arm">'
            +     stroke('M22 40L21 20', C.boot, 3.8)                             // hammer handle
            +     stroke('M14.5 20L28 20', C.paper, 7.5)                          // hammer head
            +     stroke('M36 41L24 39.5', C.paper, 6.5)                          // arm
            +     `<circle cx="22.5" cy="39.5" r="3.8" fill="${C.skin}"/>`
            +   '</g>'
            + '</g>'
            + `<path data-dl="hit" d="M5 30L0 24M3 38L-6 38M6 46L1 52" fill="none" stroke="${C.gold}" stroke-width="3" stroke-linecap="round" style="opacity:0"/>`
            + '</g>';
    }

    function sceneSvg() {
        const house = '<g transform="scale(1.68)">'
            + line(HOUSE.roof, C.ghost, 7.6) + line(HOUSE.b1, C.ghost, 7.6) + line(HOUSE.b2, C.ghost, 7.6)
            + reveal('b1', HOUSE.b1, C.mint, 7.6) + reveal('b2', HOUSE.b2, C.mint, 7.6)
            + reveal('hroof', HOUSE.roof, C.mint, 7.6) + reveal('door', HOUSE.door, C.gold, 6.84)
            + '</g>';
        return `<svg class="dl-scene" viewBox="0 0 220 168" aria-hidden="true" focusable="false">${house}${workerSvg()}</svg>`;
    }

    function html(opts = {}) {
        const title = opts.title || "DAC'S Portal";
        const status = opts.status || 'Loading…';
        const foot = opts.foot || "DAC'S PORTAL";
        let bars = '';
        for (let i = 0; i < TICKS; i++) bars += `<i data-dl="bar"${i % 4 === 0 ? ' class="tall"' : ''}></i>`;
        return `<div class="dacs-loader" role="status" aria-live="polite"><div class="dl-col">`
            + logoSvg()
            + `<div class="dl-center">${sceneSvg()}`
            + `<div class="dl-title">${esc(title)}</div>`
            + `<div class="dl-sub">DAC'S BUILDING DESIGN SERVICES</div></div>`
            + `<div class="dl-status">${esc(status)}</div>`
            + `<div class="dl-ticks" aria-hidden="true">${bars}</div>`
            + `<div class="dl-foot"><span>PLEASE WAIT</span><span>${esc(foot)}</span></div>`
            + `</div></div>`;
    }

    // ── Painting one frame ──────────────────────────────────────────────
    const TICK_COLOR = { on: C.mint, edge: C.gold, off: C.tickOff };
    const n2 = (v) => Math.round(v * 100) / 100;

    function drawStroke(el, t) {
        if (!el) return;
        // A sliver of a round-capped line is a stray dot: show nothing until it has begun.
        el.style.opacity = t <= 0.01 ? '0' : '1';
        el.setAttribute('stroke-dashoffset', t >= 1 ? '0' : String(n2(1 - t)));
    }

    function paint(parts, bars, s) {
        const p = pieces(s.load);
        for (const k of ['floor', 'd', 'a', 'cs', 'roof', 'b1', 'b2', 'hroof', 'door']) drawStroke(parts[k], p[k]);
        if (parts.roofg) parts.roofg.setAttribute('transform', `translate(0 ${n2(p.roofDrop)})`);
        const wk = worker(s.tick, !s.built);
        if (parts.body) parts.body.setAttribute('transform', wk.lean ? `rotate(${wk.lean} 40 64)` : 'rotate(0 40 64)');
        if (parts.arm) parts.arm.setAttribute('transform', `rotate(${n2(wk.angle)} 36 41)`);
        if (parts.hit) parts.hit.style.opacity = wk.hit ? '1' : '0';
        for (let i = 0; i < bars.length; i++) bars[i].style.background = TICK_COLOR[tickColor(i, bars.length, s.load)];
    }

    // ── Mounting ────────────────────────────────────────────────────────
    function mount(host, opts) {
        let raf = null;
        let stopped = false;
        const handle = {
            stop() {
                stopped = true;
                if (raf != null && w.cancelAnimationFrame) w.cancelAnimationFrame(raf);
                raf = null;
            },
        };
        if (!host) return handle;
        host.innerHTML = html(opts);
        const root = host.querySelector ? host.querySelector('.dacs-loader') : null;
        if (!root || !root.querySelectorAll) return handle;

        const parts = {};
        const bars = [];
        root.querySelectorAll('[data-dl]').forEach((el) => {
            const name = el.getAttribute('data-dl');
            if (name === 'bar') bars.push(el); else parts[name] = el;
        });

        const reduce = !!(w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches);
        if (reduce || !w.requestAnimationFrame) {
            paint(parts, bars, { load: 1, built: true, tick: 0 });
            return handle;
        }
        const now = () => (w.performance && w.performance.now ? w.performance.now() : Date.now());
        const t0 = now();
        const frame = () => {
            raf = null;
            if (stopped) return;
            // Replaced by the real content (or the page moved on): stop for good.
            if (root.isConnected === false) { stopped = true; return; }
            paint(parts, bars, state((now() - t0) / 1000));
            raf = w.requestAnimationFrame(frame);
        };
        frame();   // the first frame at once, so it never shows half-built strokes
        return handle;
    }

    w.DacsLoader = { html, mount, state, pieces, worker, tickColor };
})(typeof window !== 'undefined' ? window : this);
