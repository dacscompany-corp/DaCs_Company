// ════════════════════════════════════════════════════════════════════
// WorkMate look: the building loader (a house that draws itself while a
// worker hammers), the DAC'S stroke logo and the tick bar, as SVG strings.
//
// Used by the sign-in screen and loading overlay in admin.html, the Site
// Report phone page and the Daily Reports page. All movement is CSS
// (css/wm-look.css): no timers, nothing to stop, and it rests on a built
// house when the phone asks for reduced motion.
//
//   WmLoader.art(mode)      house + worker. mode: 'work' (loops while
//                           loading), 'once' (build, cheer, rest), 'cheer'
//                           (built house, worker cheers twice), 'rest'.
//   WmLoader.house(mode)    the house alone (no worker), same modes.
//   WmLoader.logo(mode)     the DAC'S logo, drawn stroke by stroke.
//   WmLoader.bars(n)        the tick bar, a wave running along it.
//   WmLoader.block(text, o) a whole loading panel: art, words, bars.
//   WmLoader.fill(el)       fills every [data-wm] placeholder inside el.
//
// Colours come from the theme class on an ancestor: none (light page),
// .wm-night (the dark loader) or .wm-green (the sign-in brand panel).
// ════════════════════════════════════════════════════════════════════
(function (root) {
    'use strict';

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const MODES = ['work', 'once', 'cheer', 'rest'];
    const modeOf = (m) => (MODES.indexOf(m) >= 0 ? m : 'work');

    // Path lengths are measured (see the design canvas); dash = length, gap long
    // enough that an offset of length + 8 hides the round cap too.
    const ROOF = 'M14 42 L14 36 L50 12 L86 36 L86 42';
    const BASE1 = 'M14 60 L14 86 L38 86';
    const BASE2 = 'M62 86 L86 86 L86 60';
    const DOOR = 'M40 86 L40 64 L60 64 L60 86';

    function houseSvg() {
        return '<svg class="wm-house" viewBox="0 0 100 100" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
            '<ellipse class="wm-shadow" cx="62" cy="93" rx="62" ry="3.2"/>' +
            '<g class="wm-track" stroke-width="7.6"><path d="' + ROOF + '"/><path d="' + BASE1 + '"/><path d="' + BASE2 + '"/></g>' +
            '<g class="wm-build">' +
            '<path class="wm-ink wm-hb1" d="' + BASE1 + '" stroke-width="7.6" stroke-dasharray="50 1000"/>' +
            '<path class="wm-ink wm-hb2" d="' + BASE2 + '" stroke-width="7.6" stroke-dasharray="50 1000"/>' +
            '<path class="wm-ink wm-hroof" d="' + ROOF + '" stroke-width="7.6" stroke-dasharray="98.6 1000"/>' +
            '<path class="wm-gold wm-hdoor" d="' + DOOR + '" stroke-width="6.84" stroke-dasharray="64 1000"/>' +
            '</g></svg>';
    }

    function workerSvg() {
        return '<svg class="wm-worker" viewBox="0 0 70 100" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
            '<g class="wm-jump">' +
            '<path class="wm-spark" d="M16 8 L11 1 M38 4 L38 -5 M60 8 L65 1 M4 22 L-4 22 M72 22 L80 22" stroke-width="3"/>' +
            '<path class="wm-legs" d="M37 64 L33 89 M43 64 L49 89" stroke-width="9"/>' +
            '<path d="M35 94 L27 94 M51 94 L43 94" stroke="#7C5E2A" stroke-width="6.5"/>' +
            '<g class="wm-lean">' +
            '<line class="wm-limb" x1="45" y1="41" x2="51" y2="56" stroke-width="6.5"/>' +
            '<circle cx="51.5" cy="58" r="3.6" fill="#E0BE95"/>' +
            '<rect x="31" y="34" width="17" height="33" rx="6.5" fill="#2F7350"/>' +
            '<line x1="31.5" y1="49" x2="47.5" y2="49" stroke="#C9A86A" stroke-width="2.6" stroke-linecap="butt"/>' +
            '<line x1="31.5" y1="56" x2="47.5" y2="56" stroke="#C9A86A" stroke-width="2.6" stroke-linecap="butt"/>' +
            '<rect x="35.5" y="29" width="6" height="7" fill="#E0BE95"/>' +
            '<circle cx="38" cy="24.5" r="7.8" fill="#E0BE95"/>' +
            '<path d="M28.5 22.5 A9.8 9.8 0 0 1 48.1 22.5 Z" fill="#C9A86A"/>' +
            '<line x1="24.5" y1="22.5" x2="49" y2="22.5" stroke="#C9A86A" stroke-width="3.6"/>' +
            '<g class="wm-hammer">' +
            '<line x1="22" y1="40" x2="21" y2="20" stroke="#7C5E2A" stroke-width="3.8"/>' +
            '<line class="wm-limb" x1="14.5" y1="20" x2="28" y2="20" stroke-width="7.5"/>' +
            '<line class="wm-limb" x1="36" y1="41" x2="24" y2="39.5" stroke-width="6.5"/>' +
            '<circle cx="22.5" cy="39.5" r="3.8" fill="#E0BE95"/>' +
            '</g></g></g>' +
            '<path class="wm-hit" d="M5 30 L0 24 M3 38 L-6 38 M6 46 L1 52" stroke-width="3"/>' +
            '</svg>';
    }

    function art(mode) {
        return '<span class="wm-art is-' + modeOf(mode) + '">' + houseSvg() + workerSvg() + '</span>';
    }
    function house(mode) {
        return '<span class="wm-art wm-art--solo is-' + modeOf(mode) + '">' + houseSvg() + '</span>';
    }

    function logo(mode) {
        return '<svg class="wm-logo is-' + modeOf(mode) + '" viewBox="0 8 286 164" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="9" aria-hidden="true" focusable="false">' +
            '<g class="wm-logo-track">' +
            '<path d="M80 153 L80 164 L220 164 L220 153"/>' +
            '<path d="M80 72 L80 141 L24 141 A16 16 0 0 1 8 125 L8 123 A16 16 0 0 1 24 107 L80 107"/>' +
            '<path d="M94 141 L118 72 L142 141"/>' +
            '<path d="M196 107 L174 107 A17 17 0 0 0 174 141 L258 141 A17 17 0 0 0 258 107 L219 107 A17.5 17.5 0 0 1 219 72 L268 72"/>' +
            '<path d="M80 61 L80 48 L150 16 L220 48 L220 61"/></g>' +
            '<g class="wm-build">' +
            '<path class="wm-gold wm-lfloor" d="M80 153 L80 164 L220 164 L220 153" stroke-dasharray="162 1000"/>' +
            '<path class="wm-letter wm-ld" d="M80 72 L80 141 L24 141 A16 16 0 0 1 8 125 L8 123 A16 16 0 0 1 24 107 L80 107" stroke-dasharray="233.3 1000"/>' +
            '<path class="wm-letter wm-la" d="M94 141 L118 72 L142 141" stroke-dasharray="146.1 1000"/>' +
            '<path class="wm-letter wm-lcs" d="M196 107 L174 107 A17 17 0 0 0 174 141 L258 141 A17 17 0 0 0 258 107 L219 107 A17.5 17.5 0 0 1 219 72 L268 72" stroke-dasharray="355.8 1000"/>' +
            '<g class="wm-ldrop"><path class="wm-gold wm-lroof" d="M80 61 L80 48 L150 16 L220 48 L220 61" stroke-dasharray="180 1000"/></g>' +
            '</g></svg>';
    }

    function bars(n) {
        n = n || 32;
        let out = '<span class="wm-bars" aria-hidden="true">';
        for (let i = 0; i < n; i++) {
            out += '<span class="' + (i % 4 === 0 ? 'is-tall' : '') + '" style="animation-delay:' + (i * 45) + 'ms"></span>';
        }
        return out + '</span>';
    }

    // A whole loading panel. o.sub: a second line; o.night: the dark look;
    // o.solo: the house without the worker; o.bars: how many ticks (0 = none).
    function block(text, o) {
        o = o || {};
        const nBars = o.bars == null ? 24 : o.bars;
        return '<div class="wm-load' + (o.night ? ' wm-night' : '') + '" role="status" aria-live="polite">' +
            (o.solo ? house('work') : art('work')) +
            '<div class="wm-load-text">' + esc(text) + '</div>' +
            (o.sub ? '<div class="wm-load-sub">' + esc(o.sub) + '</div>' : '') +
            (nBars ? bars(nBars) : '') + '</div>';
    }

    // <span data-wm="art|house|logo|bars" data-wm-mode="once" data-wm-n="32">
    function fill(el) {
        if (!el || !el.querySelectorAll) return;
        el.querySelectorAll('[data-wm]').forEach((ph) => {
            const kind = ph.getAttribute('data-wm'), mode = ph.getAttribute('data-wm-mode');
            const html = kind === 'logo' ? logo(mode) : kind === 'house' ? house(mode) : kind === 'bars' ? bars(+ph.getAttribute('data-wm-n') || 32) : art(mode);
            ph.insertAdjacentHTML('beforebegin', html);
            ph.parentNode.removeChild(ph);
        });
    }

    root.WmLoader = { art: art, house: house, logo: logo, bars: bars, block: block, fill: fill };
})(typeof window !== 'undefined' ? window : globalThis);
