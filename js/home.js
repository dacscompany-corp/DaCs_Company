// ════════════════════════════════════════════════════════════════════
// PUBLIC SITE (index.html) — one cinematic page, 13 Dec 2026.
// Spec: docs/superpowers/specs/2026-12-13-cinematic-website-design.md
// Scenes, project and service photo pop-outs, service panels, FAQ, old-link
// jumps and the booking form's screens. The booking rules and the save live
// in js/booking.js (DacsBooking); this file only draws the form and calls it.
// ════════════════════════════════════════════════════════════════════
(function (global) {
  /* ---------- screen-free part (tests/booking.test.js loads it in Node) ---------- */

  // old links from the four-page site (#/book, #/services, #/projects, #/home, #appointment) → a section id;
  // null for anything else, which is left alone
  const OLD = { '': 'top', home: 'top', services: 'services', projects: 'work', book: 'consult', appointment: 'consult' };
  function oldLinkTarget(hash) {
    const h = String(hash || '');
    if (!/^#\//.test(h) && h !== '#appointment') return null;
    return OLD[h.replace(/^#\/?/, '').split(/[/?#]/)[0]] || 'top';
  }

  // the services the booking form offers, grouped; ids are the ones admin labels (js/admin.js formatService)
  const BOOKING_SERVICES = [
    ['Design', [['architectural-design', 'Architectural Design', 'Planning and design that bring your vision to life.'],
      ['interior-design', 'Interior Design', 'Functional, beautiful interiors tailored to how you live.'],
      ['engineering-design', 'Engineering Design', 'Structural and engineering work for safety, efficiency and durability.']]],
    ['Build', [['vertical-construction', 'Vertical Construction', 'Our core service: multi-storey buildings, from structure to finishing.'],
      ['residential-construction', 'Residential Construction', 'Homes built from foundation to finish.'],
      ['ground-up-construction', 'Ground-Up Construction', 'From site preparation to a finished space, ready to move in.']]],
    ['Renovate', [['interior-renovation', 'Interior Renovation', 'Existing spaces transformed with careful craftsmanship.'],
      ['commercial-renovation', 'Commercial Renovation', 'Large commercial projects, planned and coordinated with precision.']]],
    ['Other', [['allied-services', 'Collaborations & Allied Services', 'Electrical and plumbing works with our partner trades.'],
      ['consultation', 'General Consultation', "Not sure yet? Tell us your plans and we'll point you to the right service."]]]
  ];
  const BOOKING_SERVICE_IDS = BOOKING_SERVICES.flatMap((g) => g[1].map((x) => x[0]));

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { oldLinkTarget, BOOKING_SERVICES, BOOKING_SERVICE_IDS };
    return;
  }

  /* ---------- the page ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const motion = root.classList.contains('motion');
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ramp = (a, b, v) => clamp((v - a) / (b - a));
  const lerp = (a, b, t) => a + (b - a) * t;
  const eout = (t) => 1 - Math.pow(1 - t, 3);
  const eio = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const smooth = (t) => t * t * (3 - 2 * t);
  const px = (n) => n.toFixed(2) + 'px';

  /* ---------- the DAC'S logo, drawn in WorkMate's order (lib/ui/wm_build_art.dart) ---------- */
  const LOGO = {
    floor: 'M80 153L80 164L220 164L220 153',
    d: 'M80 72L80 141L24 141A16 16 0 0 1 8 125L8 123A16 16 0 0 1 24 107L80 107',
    a: 'M94 141L118 72L142 141',
    cs: 'M196 107L174 107A17 17 0 0 0 174 141L258 141A17 17 0 0 0 258 107L219 107A17.5 17.5 0 0 1 219 72L268 72',
    roof: 'M80 61L80 48L150 16L220 48L220 61'
  };
  const ORDER = { floor: [0, .2], d: [.1, .3], a: [.3, .25], cs: [.4, .4], roof: [.7, .25] };
  const logoSvg = (dash) => `<svg viewBox="0 6 286 166" aria-hidden="true">` + Object.entries(LOGO).map(([k, d]) =>
    `<path data-k="${k}" class="${k === 'floor' || k === 'roof' ? 'gold' : ''}" d="${d}"${dash ? ' pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" style="opacity:0"' : ''}/>`).join('') + '</svg>';
  function drawLogo(host, t) {
    host.querySelectorAll('path').forEach((p) => {
      const [a, len] = ORDER[p.dataset.k];
      const v = clamp((t - a) / len);
      p.style.strokeDashoffset = String(1 - v);
      p.style.opacity = v <= .01 ? '0' : '1';   // a sliver of a round-capped line is a stray dot
    });
  }
  $('#barLogo').innerHTML = logoSvg(false);
  const ldLogo = $('#ldLogo'); ldLogo.innerHTML = logoSvg(true);
  const footLogo = $('#footLogo'); footLogo.innerHTML = logoSvg(true);
  if (!motion) drawLogo(footLogo, 1);

  /* ---------- story text: one span per word ---------- */
  const fill = $('#fill');
  (function splitWords(el) {
    const out = [];
    el.childNodes.forEach((n) => {
      const key = n.nodeType === 1;
      n.textContent.split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (/^\s+$/.test(part)) { out.push(document.createTextNode(part)); return; }
        const s = document.createElement('span'); s.className = 'fw' + (key ? ' k' : ''); s.textContent = part; out.push(s);
      });
    });
    el.replaceChildren(...out);
  })(fill);
  const fws = $$('.fw', fill);
  if (!motion) fws.forEach((w) => w.classList.add('on'));

  /* ---------- elements ---------- */
  const S = { hero: $('#hero'), story: $('#story'), inside: $('#inside'), drawn: $('#drawn'), work: $('#work'), svc: $('#services'), book: $('#book'), foot: $('#foot') };
  const hSky = $('#hSky'), hWord = $('#hWord'), hWi = $('#hWi'), hBldg = $('#hBldg'), hCopy = $('#hCopy'), hVeil = $('#hVeil');
  const floats = $$('.float');
  const win = { svg: $('#win'), g: $('#winG'), text: $('#winText'), fill: $('#winFill'), img: $('#winImg'), imgG: $('#winImgG') };
  const inTop = $('.in-top'), inHint = $('#inHint'), inShade = $('#inShade'), inCopy = $('#inCopy');
  const drRender = $('#drRender'), drPhoto = $('#drPhoto'), drImg = $('#drPhoto img'), drGhost = $('#drGhost'), drShade = $('#drShade'), drA = $('#drA'), drB = $('#drB'), drTag = $('#drTag');
  const reel = $('#reel'), reelBar = $('#reelBar'), pjs = $$('.pj:not(.pj-end)', reel), pjImgs = pjs.map((p) => $('img', p));
  const wds = $$('.wd');
  const bkBig = $('#bkBig'), bkBldg = $('#bkBldg'), bkCopy = $('#bkCopy');

  /* ---------- measuring: document positions, so each frame only does arithmetic ---------- */
  let vw = innerWidth, vh = innerHeight, wide = vw > 900;
  const T = {}, H = {};
  const M = { fillTop: 0, fillH: 0, floats: [], pj: [], wd: [], reelTravel: 0 };
  const docTop = (el) => el.getBoundingClientRect().top + scrollY;

  function fitHeroWord() {
    hWi.style.fontSize = '100px';
    const w = hWi.offsetWidth || 1;   // offsetWidth ignores the scroll scale on the word
    const fs = Math.min(100 * vw * .94 / w, vh * .52);
    hWi.style.fontSize = fs.toFixed(1) + 'px';
    bkBig.style.fontSize = Math.min(fs * 1.02, vw * .26).toFixed(1) + 'px';
  }
  function layoutWin() {
    const st = win.svg.parentElement, w = st.clientWidth, h = st.clientHeight;
    win.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    win.img.setAttribute('width', w); win.img.setAttribute('height', h);
    const two = w / h < .9, t = win.text, lines = two ? ['IN', 'SIDE'] : ['INSIDE'];
    t.replaceChildren(...lines.map((s) => { const ts = document.createElementNS(SVGNS, 'tspan'); ts.textContent = s; ts.setAttribute('x', w / 2); return ts; }));
    t.setAttribute('font-size', 100);
    const widest = Math.max(...[...t.children].map((ts) => ts.getComputedTextLength())) || 1;
    const fs = Math.min(100 * (two ? .9 : .93) * w / widest, two ? h * .3 : h * .56);
    t.setAttribute('font-size', fs.toFixed(1));
    const cap = fs * .72, lh = fs * .88;
    const y0 = h / 2 - (cap + (lines.length - 1) * lh) / 2 + cap;
    [...t.children].forEach((ts, i) => ts.setAttribute('y', (y0 + i * lh).toFixed(1)));
    let ox = w / 2;
    // dive through the second I (INS|I|DE): it sits near the middle, so the zoom stays centred
    const oyLine = two ? y0 + lh : y0;
    try { const ex = t.getExtentOfChar(3); ox = ex.x + ex.width / 2; } catch (e) { /* keep the centre */ }
    Object.assign(win, { w, h, fs, ox, oy: oyLine - cap / 2, big: Math.max(w / (fs * .15), h / (fs * .5)) * 1.3 });
  }
  function sizeReel() {
    if (motion && wide) {
      const travel = Math.max(0, reel.scrollWidth - vw);
      M.reelTravel = travel;
      S.work.style.height = (vh + travel * 1.05 + vh * .3).toFixed(0) + 'px';
    } else { M.reelTravel = 0; S.work.style.height = ''; reel.style.transform = ''; }
  }
  function measure() {
    vw = innerWidth; vh = innerHeight; wide = vw > 900;
    root.style.setProperty('--cta-w', $('.cta').offsetWidth + 'px');
    fitHeroWord(); sizeReel(); layoutWin();
    for (const k in S) { T[k] = docTop(S[k]); H[k] = S[k].offsetHeight; }
    M.fillTop = docTop(fill); M.fillH = fill.offsetHeight;
    floats.forEach((f) => { f.style.transform = ''; });   // measure where they sit, not where parallax moved them
    M.floats = floats.map((f) => ({ c: docTop(f) + f.offsetHeight / 2, s: +f.dataset.speed, r: +f.dataset.rot }));
    // offsetLeft ignores the reel's own transform: it is each card's centre with the reel at rest
    M.pj = pjs.map((p) => ({ x: p.offsetLeft + p.offsetWidth / 2, y: docTop(p) + p.offsetHeight / 2 }));
    M.wd = wds.map((w) => { const b = w.firstElementChild; return docTop(b) + b.offsetHeight / 2; });   // the word line, not its open panel
    kick();
  }
  const prog = (k) => clamp((sy - T[k]) / Math.max(1, H[k] - vh));
  const inView = (k, pad = 0) => sy + vh > T[k] - pad && sy < T[k] + H[k] + pad;

  /* ---------- smoothed scroll and pointer: every layer eases toward the real values ---------- */
  let sy = scrollY, running = false, last = 0;
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  const L = { run: motion, done: 0, total: 1, shown: 0, out: false };

  function heroUpdate() {
    if (!inView('hero')) return;
    const p = prog('hero');
    hSky.style.transform = `translate3d(${px(ptr.x * -10)},${px(p * -.05 * vh + ptr.y * -6)},0) scale(${(1 + p * .06).toFixed(4)})`;
    hWord.style.transform = `translate3d(${px(ptr.x * -18)},${px(p * .17 * vh + ptr.y * -9)},0) scale(${(1 - p * .07).toFixed(4)})`;
    hBldg.style.transform = `translate3d(${px(ptr.x * 26)},${px(p * -.42 * vh + ptr.y * 10)},0) scale(${(1 + p * .1).toFixed(4)})`;
    hCopy.style.transform = `translate3d(0,${px(p * -.1 * vh)},0)`;
    hCopy.style.opacity = (1 - ramp(.32, .66, p)).toFixed(3);
    hVeil.style.opacity = ramp(.66, 1, p).toFixed(3);
  }
  function storyUpdate() {
    if (!inView('story', vh * .2)) return;
    const q = ramp(M.fillTop - vh * .8, M.fillTop + M.fillH - vh * .42, sy);
    const lit = Math.round(q * fws.length);
    if (lit !== storyUpdate.lit) { fws.forEach((w, i) => w.classList.toggle('on', i < lit)); storyUpdate.lit = lit; }
    M.floats.forEach((f, i) => {
      const d = f.c - (sy + vh / 2);
      floats[i].style.transform = `translate3d(0,${px(d * f.s * (wide ? 1 : .35))},0) rotate(${(f.r * clamp(d / vh, -1, 1)).toFixed(2)}deg)`;
    });
  }
  function insideUpdate(p) {
    if (p === undefined) { if (!inView('inside')) return; p = prog('inside'); }
    const z = Math.pow(ramp(.2, .84, p), 2.4);
    const s = 1 + z * (win.big - 1);
    const cx = lerp(win.ox, win.w / 2, z), cy = lerp(win.oy, win.h / 2, z);   // the I drifts to the centre as it grows
    win.g.setAttribute('transform', `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${s.toFixed(4)}) translate(${(-win.ox).toFixed(1)} ${(-win.oy).toFixed(1)})`);
    win.fill.setAttribute('opacity', ramp(.7, .88, p).toFixed(3));
    const k = 1.3 - .26 * eio(ramp(0, .92, p)), dx = lerp(-.035, .025, p) * win.w;
    win.imgG.setAttribute('transform', `translate(${(win.w / 2 + dx).toFixed(1)} ${(win.h / 2).toFixed(1)}) scale(${k.toFixed(4)}) translate(${(-win.w / 2).toFixed(1)} ${(-win.h / 2).toFixed(1)})`);
    inHint.style.opacity = (1 - ramp(.12, .26, p)).toFixed(3);
    inTop.style.opacity = (1 - ramp(.5, .7, p)).toFixed(3);
    const c = ramp(.84, .96, p);
    inShade.style.opacity = c.toFixed(3);
    inCopy.style.opacity = c.toFixed(3);
    inCopy.style.transform = `translate3d(0,${px((1 - eout(c)) * 30)},0)`;
  }
  function drawnUpdate() {
    if (!inView('drawn')) return;
    const p = prog('drawn'), a = eio(ramp(0, .5, p)), b = eio(ramp(.44, .8, p));
    drRender.style.transform = `perspective(1400px) translate3d(0,${px((1 - a) * .08 * vh)},0) rotateY(${lerp(-26, 10, a).toFixed(2)}deg) rotateX(${lerp(14, -2, a).toFixed(2)}deg) scale(${(lerp(.82, 1, eout(ramp(0, .45, p))) * (1 + b * .7)).toFixed(4)})`;
    drRender.style.opacity = (1 - ramp(.52, .76, p)).toFixed(3);
    const r = Math.hypot(vw, vh) * .62 * b;
    drPhoto.style.clipPath = `circle(${r.toFixed(1)}px at 50% 47%)`;
    drImg.style.transform = `scale(${lerp(1.32, 1.04, eio(ramp(.44, 1, p))).toFixed(4)}) translate3d(${lerp(2, -2, p).toFixed(2)}%,0,0)`;
    drGhost.style.transform = `translate3d(${px(-p * .5 * vw)},0,0)`;
    drA.style.opacity = (1 - ramp(.34, .44, p)).toFixed(3);
    drA.style.transform = `translate3d(0,${px(-ramp(.34, .44, p) * 24)},0)`;
    const cb = ramp(.74, .86, p);
    drB.style.opacity = cb.toFixed(3);
    drB.style.transform = `translate3d(0,${px((1 - eout(cb)) * 30)},0)`;
    drShade.style.opacity = cb.toFixed(3);
    const tag = p > .62 ? 'Turnover photo' : 'Proposal render';
    if (drTag.textContent !== tag) drTag.textContent = tag;
  }
  function workUpdate() {
    if (!inView('work', vh * .3)) return;
    if (M.reelTravel) {
      const p = prog('work'), x = -ramp(.06, .94, p) * M.reelTravel;
      reel.style.transform = `translate3d(${px(x)},0,0)`;
      reelBar.style.transform = `scaleX(${ramp(.06, .94, p).toFixed(4)})`;
      M.pj.forEach((c, i) => { const d = clamp((x + c.x - vw / 2) / vw, -1, 1); pjImgs[i].style.transform = `translate3d(${(d * -7).toFixed(2)}%,0,0)`; });
    } else {
      M.pj.forEach((c, i) => { const d = clamp((c.y - (sy + vh / 2)) / vh, -1, 1); pjImgs[i].style.transform = `translate3d(0,${(d * -7).toFixed(2)}%,0)`; });
    }
  }
  function svcUpdate() {
    if (!inView('svc', vh * .2)) return;
    const mid = sy + vh * .5, band = vh * (wide ? .3 : .26);
    M.wd.forEach((c, i) => {
      const t = smooth(clamp(1 - Math.abs(c - mid) / band)).toFixed(3);
      if (wds[i]._t !== t) { wds[i].style.setProperty('--t', t); wds[i]._t = t; }
    });
  }
  function bookUpdate() {
    if (!inView('book')) return;
    const p = prog('book'), rise = eout(ramp(0, .62, p));
    bkBig.style.transform = `translate3d(0,${px(lerp(0, .1, p) * vh)},0)`;
    bkBldg.style.transform = `translate3d(0,${px((1 - rise) * .55 * vh)},0) scale(${lerp(.9, 1, rise).toFixed(4)})`;
    const c = ramp(.28, .5, p);
    bkCopy.style.opacity = c.toFixed(3);
    bkCopy.style.transform = `translate3d(0,${px((1 - eout(c)) * 34)},0)`;
  }
  function footUpdate() {
    if (!motion || sy + vh < T.foot) return;
    drawLogo(footLogo, ramp(T.foot - vh * .9, T.foot - vh * .25, sy));
  }

  function update() {
    if (!motion) return;
    heroUpdate(); storyUpdate(); insideUpdate(); drawnUpdate(); workUpdate(); svcUpdate(); bookUpdate(); footUpdate();
  }

  /* ---------- loader: counts what has really arrived, finishes in about 1.4 s after that ---------- */
  const PRE = ['assets/images/home/hero-sky.jpg', 'assets/images/home/hero-building.webp', 'assets/images/home/lamp.webp', 'assets/images/home/park-top.jpg', 'assets/images/home/render-aum.webp', 'assets/images/home/aum-front.jpg'];
  function loaderFrame(dt) {
    const target = L.done / L.total;
    if (L.shown < target) L.shown = Math.min(target, L.shown + Math.max(.7 * dt, (target - L.shown) * Math.min(1, dt * 2.5)));
    $('#ldNum').textContent = String(Math.round(L.shown * 100));
    drawLogo(ldLogo, L.shown);
    if (L.shown >= 1 && !L.out) finishLoader();
  }
  function finishLoader() {
    L.out = true;
    setTimeout(() => {
      const ld = $('#loader');
      ld.classList.add('is-out');
      root.classList.add('is-ready');
      root.classList.remove('is-loading');
      measure();
      const gone = () => { ld.remove(); L.run = false; };
      ld.addEventListener('transitionend', gone, { once: true });
      setTimeout(gone, 1600);
    }, 260);
  }

  function frame(now) {
    const raw = (now - last) / 1000 || .016; last = now;
    const dt = Math.min(.1, raw);   // a slow frame still moves the layers the right distance
    const ty = scrollY;
    sy += (ty - sy) * (1 - Math.exp(-dt * 11));
    if (Math.abs(ty - sy) < .1) sy = ty;
    const kp = 1 - Math.exp(-dt * 4.5);
    ptr.x += (ptr.tx - ptr.x) * kp; ptr.y += (ptr.ty - ptr.y) * kp;
    if (L.run && !L.out) loaderFrame(Math.min(.5, raw));
    update();
    const busy = Math.abs(ty - sy) > .1 || Math.abs(ptr.tx - ptr.x) > .002 || Math.abs(ptr.ty - ptr.y) > .002 || (L.run && !L.out);
    if (busy) requestAnimationFrame(frame); else running = false;
  }
  function kick() { if (!motion || running) return; running = true; last = performance.now(); requestAnimationFrame(frame); }

  /* ---------- start ---------- */
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (motion) {
    scrollTo(0, 0); sy = 0;
    L.total = PRE.length;
    PRE.forEach((src) => { const im = new Image(); im.onload = im.onerror = () => { L.done++; kick(); }; im.src = src; });
    setTimeout(() => { L.done = L.total; kick(); }, 7000);   // never hold the page hostage to one slow photo
    addEventListener('scroll', kick, { passive: true });
    if (matchMedia('(pointer: fine)').matches) {
      addEventListener('pointermove', (e) => { ptr.tx = e.clientX / vw - .5; ptr.ty = e.clientY / vh - .5; kick(); }, { passive: true });
    }
  } else {
    insideUpdate(1);
  }
  let rT; addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(measure, 120); });
  measure();
  if (document.fonts) document.fonts.ready.then(() => { measure(); if (!motion) insideUpdate(1); });
  addEventListener('load', measure);

  /* ---------- project photos: point at one (or tap it) and it pops out to show the whole picture ---------- */
  const peek = $('#peek'), pCard = $('.peek-card', peek), pImg = $('img', pCard), pName = $('.peek-cap b', pCard), pMeta = $('.peek-cap span', pCard), pDesc = $('.peek-cap em', pCard);
  const hoverable = matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!hoverable) $('#peekHint').textContent = 'Tap one to see all of it.';
  const P = { card: null, locked: false, anim: null, timer: 0, leaving: null, hover: null, quiet: 0 };
  // wait until the page has stopped moving under the cursor, so a scroll doesn't flicker photos open and shut
  function tryOpen() { const wait = P.quiet - performance.now(); if (wait > 0) { P.timer = setTimeout(tryOpen, wait); return; } if (P.hover) openPeek(P.hover, false); }
  const POP = 'cubic-bezier(.2,1.28,.34,1)';   // overshoots a touch, then settles: a pop, not a slide
  const frameOf = (card) => (card.matches('.wd-p') ? card : $('.pj-ph', card));
  const focusBack = (card) => (card.matches('.wd-p') ? card.closest('.wd-btn') : $('.pj-ph', card)).focus({ preventScroll: true });
  const frameBox = (card) => { const r = frameOf(card).getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; };
  function fullBox(card) {
    const im = $('img', card), nw = im.naturalWidth || 4, nh = im.naturalHeight || 3, m = 18, top0 = 72;
    const maxW = vw > 900 ? Math.min(vw * .7, 1180) : vw - m * 2, maxH = Math.min(vh - top0 - m, vh * .8);
    const k = Math.min(maxW / nw, maxH / nh), w = nw * k, h = nh * k, f = frameBox(card);
    const cx = clamp(f.l + f.w / 2, m + w / 2, vw - m - w / 2), cy = clamp(f.t + f.h / 2, top0 + h / 2, Math.max(top0 + h / 2, vh - m - h / 2));
    return { l: cx - w / 2, t: cy - h / 2, w, h };
  }
  const key = (b, r, o) => ({ left: b.l + 'px', top: b.t + 'px', width: b.w + 'px', height: b.h + 'px', borderRadius: r + 'px', opacity: o });
  function settleLeaving() { if (P.leaving) { P.leaving.classList.remove('is-peek'); P.leaving = null; } }
  function openPeek(card, locked) {
    clearTimeout(P.timer);
    if (P.card === card) { setLock(locked || P.locked); return; }
    if (P.card) closePeek(true);
    settleLeaving();
    const im = $('img', card);
    P.card = card;
    const svcPh = card.matches('.wd-p');
    pImg.src = im.currentSrc || im.src; pImg.alt = im.alt || (card.dataset.n + ', ' + card.dataset.m);
    pName.textContent = svcPh ? card.dataset.n : $('h3', card).textContent;
    pMeta.textContent = svcPh ? card.dataset.m : $('p', card).textContent + ', turnover photo';
    pDesc.textContent = card.dataset.d || ''; pDesc.hidden = !card.dataset.d;
    peek.classList.add('is-on'); peek.setAttribute('aria-hidden', 'false');
    setLock(locked);
    card.classList.add('is-peek');
    if (P.anim) P.anim.cancel();
    P.anim = pCard.animate([key(frameBox(card), 4, 0), key(fullBox(card), 10, 1)], { duration: motion ? 640 : 0, easing: POP, fill: 'forwards' });
    // a photo still downloading has no shape yet: once it arrives, reshape the pop-out so none of it is cropped
    if (!im.naturalWidth) {
      im.loading = 'eager';
      im.addEventListener('load', () => {
        if (P.card !== card) return;
        const r = pCard.getBoundingClientRect();
        if (P.anim) P.anim.cancel();
        P.anim = pCard.animate([key({ l: r.left, t: r.top, w: r.width, h: r.height }, 10, 1), key(fullBox(card), 10, 1)], { duration: motion ? 360 : 0, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'forwards' });
      }, { once: true });
    }
  }
  function setLock(on) { P.locked = !!on; peek.classList.toggle('is-locked', P.locked); }
  function closePeek(now) {
    if (!P.card) return;
    const card = P.card;
    P.card = null; setLock(false); clearTimeout(P.timer);
    peek.classList.remove('is-on'); peek.setAttribute('aria-hidden', 'true');
    const r = pCard.getBoundingClientRect(), cur = { l: r.left, t: r.top, w: r.width, h: r.height };
    if (P.anim) P.anim.cancel();
    if (now || !motion) { card.classList.remove('is-peek'); P.anim = null; return; }
    P.leaving = card;
    const a = pCard.animate([key(cur, 10, 1), key(frameBox(card), 4, 1)], { duration: 440, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' });
    P.anim = a;
    a.onfinish = () => { if (P.anim === a) { a.cancel(); P.anim = null; } if (P.leaving === card) settleLeaving(); };
  }
  pjs.forEach((card) => {
    const ph = $('.pj-ph', card);
    ph.tabIndex = 0; ph.setAttribute('role', 'button');
    ph.setAttribute('aria-label', 'See the whole photo of ' + $('h3', card).textContent);
    if (hoverable) {
      ph.addEventListener('pointerenter', () => { P.hover = card; clearTimeout(P.timer); P.timer = setTimeout(tryOpen, P.card ? 0 : 110); });
      ph.addEventListener('pointerleave', () => { if (P.hover === card) P.hover = null; clearTimeout(P.timer); if (P.card === card && !P.locked) closePeek(); });
    }
    ph.addEventListener('click', () => (P.card === card && P.locked ? closePeek() : openPeek(card, true)));
    ph.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPeek(card, true); } });
  });
  peek.addEventListener('click', () => { const c = P.card; closePeek(); if (c) focusBack(c); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && P.card) { const c = P.card; closePeek(); focusBack(c); } });
  addEventListener('scroll', () => { P.quiet = performance.now() + 280; if (P.card) closePeek(); }, { passive: true });   // the cards move on scroll: tuck it back
  addEventListener('resize', () => { if (P.card) closePeek(true); });

  /* ---------- facts count up once, when they come into view ---------- */
  const facts = $$('#facts dd');
  if (motion && 'IntersectionObserver' in window) {
    facts.forEach((dd) => { dd.dataset.final = dd.textContent; dd.textContent = '0' + (dd.textContent.includes('+') ? '+' : ''); });
    const io = new IntersectionObserver((ents) => {
      if (!ents.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (now) => {
        const t = eout(clamp((now - t0) / 1400));
        facts.forEach((dd) => { const n = +dd.dataset.count; dd.textContent = Math.round(n * t) + (dd.dataset.final.includes('+') ? '+' : ''); });
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, { threshold: .4 });
    io.observe($('#facts'));
  }

  /* ---------- booking: four short steps, one question at a time ---------- */
  // each section starts on its own: if one throws, the rest of the page still works (and the error is reported)
  function safely(fn) {
    try { fn(); } catch (e) {
      if (typeof _dacsReportError === 'function') _dacsReportError('error', 'home.js ' + (fn.name || 'section') + ': ' + ((e && e.message) || e), 'js/home.js', 0, 0, e && e.stack);
    }
  }

  safely(function booking() {
    const form = $('#bk');
    if (!form || !global.DacsBooking || typeof global.DacsBooking.submitRequest !== 'function') return;
    const DacsBooking = global.DacsBooking;
    const EASE = 'cubic-bezier(.16,1,.3,1)';
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const icon = (body) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + body.replace(/<(path|rect|circle)\b/g, '<$1 pathLength="1"') + '</svg>';
    // the choices come from js/booking.js, so the form, admin and the tests agree; only the icons live here
    const MEET_ICON = {
      office: '<path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/>',
      site: '<path d="M20 10c0 6.5-8 12-8 12s-8-5.5-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
      online: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10.5l6-3.5v10l-6-3.5"/>'
    };
    const MEET = DacsBooking.MEETINGS.map((m) => [m.id, m.label, m.sub, MEET_ICON[m.id] || '']);
    // the services, grouped so they're quicker to scan (ids: the ones admin labels)
    const SERVICES = BOOKING_SERVICES;
    const PROP_ICON = {
      'Condominium unit': '<rect x="5" y="2.5" width="14" height="19" rx="1.5"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/><path d="M10.5 21.5v-3h3v3"/>',
      'House': '<path d="M3 11.5L12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
      'Apartment / multi-storey building': '<path d="M2 21h20"/><rect x="3.5" y="9" width="7" height="12"/><rect x="10.5" y="3" width="10" height="18"/><path d="M14 7h3M14 11h3M14 15h3M6 13h2M6 17h2"/>',
      'Commercial space': '<path d="M3.5 10v11h17V10"/><path d="M2 10l2.2-6h15.6L22 10z"/><path d="M9.5 21v-6h5v6"/>'
    };
    const PROPS = DacsBooking.PROPERTIES.map((l) => [l, PROP_ICON[l] || '']);
    const BUDGETS = DacsBooking.BUDGETS;
    const LOCS = DacsBooking.LOCS;
    const TIMES = [['Morning', DacsBooking.TIMES.filter((t) => / AM$/.test(t))], ['Afternoon', DacsBooking.TIMES.filter((t) => / PM$/.test(t))]];
    const NEXT = ['Next: your project', 'Next: pick a time', 'Next: your contact details', 'Send my request'];
    const NEED = {
      1: [['meeting', 'Choose how to meet'], ['service', 'Pick a service']],
      2: [['property', 'Pick a property type'], ['budget', 'Pick a budget range'], ['location', 'Add the location']],
      3: [['date', 'Pick a date'], ['time', 'Pick a time']],
      4: [['name', 'Add your name'], ['email', 'Add your email'], ['phone', 'Add your number']]
    };

    /* the answer buttons */
    const opt = (f, v, inner, cls) => `<button type="button" class="opt${cls || ''}" data-f="${f}" data-v="${esc(v)}" aria-pressed="false">${inner}<span class="tick" aria-hidden="true">${TICK}</span></button>`;
    $('#bkMeets').innerHTML = MEET.map(([id, l, sub, ic]) => opt('meeting', id, `<span class="ic">${icon(ic)}</span><span class="ot"><b>${l}</b><small>${sub}</small></span>`)).join('');
    $('#bkSvcs').innerHTML = SERVICES.map(([g, list]) => `<div class="sg" role="group" aria-label="${g}"><p class="sg-l" aria-hidden="true">${g}</p><div class="chips">` +
      list.map(([id, l]) => `<button type="button" class="chip" data-f="service" data-v="${id}" aria-pressed="false"><span class="ck" aria-hidden="true">${TICK}</span>${esc(l)}</button>`).join('') + '</div></div>').join('');
    $('#bkProps').innerHTML = PROPS.map(([l, ic]) => opt('property', l, `<span class="ic">${icon(ic)}</span><b>${esc(l)}</b>`)).join('');
    $('#bkBudgets').innerHTML = BUDGETS.map((l, i) => opt('budget', l, (i < 5
      ? '<svg class="bars" viewBox="0 0 34 18" aria-hidden="true">' + [0, 1, 2, 3, 4].map((j) => `<rect x="${j * 7}" y="${(18 - (j + 1) * 3.6).toFixed(1)}" width="5" height="${((j + 1) * 3.6).toFixed(1)}" rx="1"${j <= i ? ' class="on"' : ''}/>`).join('') + '</svg>'
      : '<span class="qm" aria-hidden="true">?</span>') + `<b>${esc(l)}</b>`)).join('');
    $('#bkLocs').innerHTML = LOCS.map((l) => `<button type="button" class="chip" data-loc="${esc(l)}" aria-pressed="false">${esc(l)}</button>`).join('');
    $('#bkTimes').innerHTML = TIMES.map(([g, list]) => `<div class="tg"><p class="tg-l">${g}</p><div class="tg-row">` + list.map((t) => opt('time', t, `<b>${t}</b>`, ' time')).join('') + '</div></div>').join('');

    /* state */
    const B = { meeting: '', service: '', property: '', budget: '', location: '', details: '', date: '', time: '', name: '', email: '', phone: '' };
    let step = 1, reached = 1, done = false, tried = false, busy = false, leaving = null;
    const touched = {};
    const view = $('#bkView'), steps = $$('.bk-step', view), railEl = $('#bkRail'), rail = $$('button', railEl);
    const btnNext = $('#bkNext'), lbl = $('#bkNextLbl'), btnBack = $('#bkBack');
    const tkRows = $$('.tk-row'), tkRing = $('#tkRing'), tkNum = $('#tkNum'), tkTitle = $('#tkTitle');
    const locIn = $('#bkLoc'), noteBtn = $('#bkNoteBtn'), noteWrap = $('#bkNoteWrap'), noteIn = $('#bkNote'), times = $('#bkTimes');
    const FLD = { name: $('#bkName'), email: $('#bkEmail'), phone: $('#bkPhone') };
    const svc = (id) => SERVICES.flatMap((g) => g[1]).find((x) => x[0] === id);
    const meetName = () => (MEET.find((m) => m[0] === B.meeting) || [])[1] || '';

    /* dates: the rules live in js/booking.js (local keys, tomorrow to three months ahead, never Sunday) */
    const dkey = (d) => DacsBooking.dateKey(d);
    const pkey = (k) => DacsBooking.parseDateKey(k);
    const bookable = (d) => DacsBooking.isBookable(d, new Date());
    const canShow = (y, m) => DacsBooking.canShowMonth(y, m, new Date());
    const firstMonth = () => { const d = DacsBooking.bookingWindow(new Date()).min; return { y: d.getFullYear(), m: d.getMonth() }; };
    let cal = firstMonth();
    const sched = () => DacsBooking.formatPreferred(B.date, B.time);

    function ok(k) {
      const v = String(B[k] || '').trim();
      if (k === 'name' || k === 'location') return v.length >= 2;
      if (k === 'email') return /^\S+@\S+\.\S+$/.test(v);
      if (k === 'phone') return v.replace(/\D/g, '').length >= 7;
      return !!v;
    }
    function need() {
      for (const [k, m] of NEED[step] || []) {
        if (ok(k)) continue;
        if (k === 'email' && B.email.trim()) return [k, 'Check your email'];
        if (k === 'phone' && B.phone.trim()) return [k, 'Check your number'];
        return [k, m];
      }
      // the same check the save makes (js/booking.js), so a step never moves on with an answer the save would refuse
      const msg = DacsBooking.validateStep(step, B);
      return msg ? [(NEED[step] || [['']])[0][0], msg] : null;
    }
    const stepOk = (n) => (NEED[n] || []).every(([k]) => ok(k));

    /* the request card */
    const VAL = { meeting: meetName, service: () => (svc(B.service) || [])[1] || '', property: () => B.property, budget: () => B.budget, location: () => B.location.trim(), schedule: sched };
    function ticket() {
      let n = 0;
      tkRows.forEach((r) => {
        const v = VAL[r.dataset.row](), out = $('.tk-v', r), was = out.dataset.v || '';
        if (v) n++;
        r.classList.toggle('is-set', !!v);
        if (v === was) return;
        out.dataset.v = v;
        if (r.dataset.row === 'location' && v && was) { $('.tk-in', out).textContent = v; return; }   // typing: don't replay per key
        out.innerHTML = `<span class="tk-in">${esc(v || '—')}</span>`;
      });
      tkRing.style.strokeDashoffset = String(1 - n / 6);
      tkNum.textContent = n + '/6';
    }

    /* the rail, Back, and the Continue button that names what is missing */
    function nextLabel() {
      if (busy) return;
      const m = need(), text = m ? m[1] : NEXT[step - 1], ready = !m;
      // the moment a step is complete, bring the button into view so the way on is obvious
      if (ready && !btnNext.classList.contains('is-ready') && !leaving && step < 4) queueNudge($('.bk-foot', form));
      btnNext.classList.toggle('is-ready', ready);
      if (lbl.textContent === text) return;
      lbl.textContent = text;
      if (motion) lbl.animate([{ transform: 'translateY(70%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: EASE });
    }
    function ui() {
      rail.forEach((b, i) => {
        const n = i + 1;
        b.disabled = done || n > reached;
        b.classList.toggle('is-done', done || n < step || (n <= reached && n !== step && stepOk(n)));
        b.setAttribute('aria-current', !done && n === step ? 'step' : 'false');
      });
      railEl.style.setProperty('--p', String(done ? 1 : (step - 1) / 3));
      btnBack.hidden = step === 1 || done;
      form.classList.toggle('is-done', done);
      tkRows.forEach((r) => { r.disabled = done || +r.dataset.go > reached; r.classList.toggle('is-here', !done && +r.dataset.go === step); });
      nextLabel();
    }

    /* inside a step, each question waits until the one before it is answered */
    function nudge(el) {
      const r = el.getBoundingClientRect(), over = r.bottom - (innerHeight - 24);
      if (over > 0) scrollBy({ top: Math.min(over, r.top - 100), behavior: motion ? 'smooth' : 'auto' });
    }
    // one glide, after the newly opened question has finished growing, to whichever target sits lowest
    let nzT = 0, nzEl = null;
    function queueNudge(el) {
      if (!nzEl || el.getBoundingClientRect().bottom > nzEl.getBoundingClientRect().bottom) nzEl = el;
      clearTimeout(nzT);
      nzT = setTimeout(() => { const e = nzEl; nzEl = null; nudge(e); }, motion ? 700 : 0);
    }
    function bars() {
      if (!motion) return;
      $$('.bars rect', form).forEach((r, i) => r.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }],
        { duration: 650, delay: 200 + Math.floor(i / 5) * 60 + (i % 5) * 55, easing: EASE, fill: 'backwards' }));
    }
    function reveal(instant) {
      let first = null;
      $$('.q[data-after]', steps[step - 1] || form).forEach((q) => {
        const show = ok(q.dataset.after), was = !q.classList.contains('is-wait');
        q.classList.toggle('is-wait', !show);
        q.inert = !show;
        if (show && !was && !instant) { first = first || q; if (q.dataset.q === 'budget') bars(); }
      });
      if (first) queueNudge(first);
    }
    function where() {
      const loc = B.location.trim();
      $('#bkWhereT').textContent = B.meeting === 'office' ? 'Office visit, at our office in Quezon City.'
        : B.meeting === 'online' ? "Online call. We'll send you a video link."
        : `Site visit. We'll come to ${loc || 'your property'}.`;
    }
    function recap() {
      const s = sched();
      $('#bkRecap').innerHTML = `We'll confirm your <b>${esc((meetName() || 'consultation').toLowerCase())}</b>${s ? ` for <b>${esc(s)}</b>` : ''} within 24 hours.`;
    }
    function after() { ticket(); reveal(); ui(); recap(); }

    function set(f, v) {
      B[f] = v;
      $$(`[data-f="${f}"]`, form).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
      if (f === 'service') {
        const s = svc(v), d = $('#bkSvcDesc');
        d.innerHTML = `<b>${esc(s[1])}</b>: ${esc(s[2])}`;
        d.hidden = false;
        if (motion) d.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: EASE });
      }
      if (f === 'date') {
        $('#bkDateLong').textContent = pkey(v).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' });
        if (times.classList.contains('is-off')) {
          times.classList.remove('is-off'); times.inert = false;
          if (motion) $$('.opt', times).forEach((b, i) => b.animate([{ opacity: 0, transform: 'translateY(14px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 60 + i * 65, easing: EASE, fill: 'backwards' }));
          if (!wide) queueNudge($('#bkTimesCol'));
        }
      }
      if (f === 'meeting') where();
      after();
    }

    /* moving between steps: the old one slides out, the new one slides in, the card eases to its new height */
    let rmT = 0;
    const remeasure = () => { clearTimeout(rmT); rmT = setTimeout(measure, 140); };
    function settle() {
      if (!leaving) return;
      leaving.getAnimations().forEach((a) => a.cancel());
      leaving.hidden = true; leaving.classList.remove('is-leaving'); leaving = null;
      view.getAnimations().forEach((a) => a.cancel());
      view.classList.remove('is-moving');
      remeasure();
    }
    function go(n) {
      if (n === step || busy) return;
      settle();
      const from = steps[step - 1], to = steps[n - 1], dir = n > step ? 1 : -1, h0 = view.offsetHeight;
      step = n; reached = Math.max(reached, Math.min(n, 4));
      if (n === 3) renderCal();
      view.classList.add('no-tr');
      from.hidden = true; to.hidden = false;
      reveal(true);
      if (n === 4) Object.keys(FLD).forEach(fieldState);
      const h1 = view.offsetHeight;
      requestAnimationFrame(() => requestAnimationFrame(() => view.classList.remove('no-tr')));
      ui();
      if (motion) {
        leaving = from;
        from.hidden = false; from.classList.add('is-leaving'); view.classList.add('is-moving');
        from.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-36 * dir}px)` }], { duration: 280, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
        to.animate([{ opacity: 0, transform: `translateX(${44 * dir}px)` }, { opacity: 1, transform: 'none' }], { duration: 640, delay: 110, easing: EASE, fill: 'backwards' });
        $$(':scope > .q:not(.is-wait), :scope > .rise', to).forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 640, delay: 170 + i * 80, easing: EASE, fill: 'backwards' }));
        if (n === 2 && !$('[data-q="budget"]', to).classList.contains('is-wait')) bars();
        view.animate([{ height: h0 + 'px' }, { height: h1 + 'px' }], { duration: 560, easing: EASE }).onfinish = settle;
      } else remeasure();
      const t = $('.step-t', to);
      if (t) t.focus({ preventScroll: true });
      const r = form.getBoundingClientRect();
      if (r.top < 64) scrollTo({ top: scrollY + r.top - 90, behavior: motion ? 'smooth' : 'auto' });
    }

    function next() {
      if (busy || done) return;
      const m = need();
      if (!m) { if (step < 4) go(step + 1); else send(); return; }
      if (step === 4) { tried = true; Object.keys(FLD).forEach(fieldState); }
      if (motion) btnNext.animate([{ transform: 'none' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(2px)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
      const q = $(`[data-q="${m[0]}"]`, steps[step - 1]);
      if (!q) return;
      q.classList.remove('is-flag'); void q.offsetWidth; q.classList.add('is-flag');
      const r = q.getBoundingClientRect();
      if (r.top < 80 || r.top > innerHeight - 140) scrollTo({ top: scrollY + r.top - 140, behavior: motion ? 'smooth' : 'auto' });
      const c = $('input, textarea, button:not(:disabled)', q);
      if (c) c.focus({ preventScroll: true });
    }
    const errEl = $('#bkErr');
    function showErr(msg) { errEl.textContent = msg || ''; errEl.hidden = !msg; }
    // the real save (js/booking.js): one plain insert; on a failure every answer stays and the visitor can try again
    function send() {
      if (busy) return;
      busy = true;
      showErr('');
      btnNext.classList.add('is-sending');
      lbl.textContent = 'Sending…';
      DacsBooking.submitRequest(B).then(({ ref }) => {
        busy = false;
        btnNext.classList.remove('is-sending');
        $('#bkRef').textContent = 'Reference ' + ref;
        $('#bkThanksName').textContent = B.name.trim().split(/\s+/)[0];
        $('#bkDoneMsg').textContent = `We'll confirm your ${meetName().toLowerCase()} for ${sched()} within 24 hours, by email at ${B.email.trim()} or by phone at ${B.phone.trim()}.`;
        done = true;
        tkTitle.textContent = 'Request ready';
        go(5);
      }, (e) => {
        busy = false;
        btnNext.classList.remove('is-sending');
        lbl.textContent = '';
        nextLabel();
        showErr((e && e.message) || DacsBooking.ERR_SAVE);
        errEl.focus({ preventScroll: true });
      });
    }

    /* calendar */
    function renderCal(dir) {
      const today = dkey(new Date());
      $('#calTitle').textContent = new Date(cal.y, cal.m, 1).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
      const pv = new Date(cal.y, cal.m - 1, 1), nx = new Date(cal.y, cal.m + 1, 1);
      $('#calPrev').disabled = !canShow(pv.getFullYear(), pv.getMonth());
      $('#calNext').disabled = !canShow(nx.getFullYear(), nx.getMonth());
      const lead = (new Date(cal.y, cal.m, 1).getDay() + 6) % 7, count = new Date(cal.y, cal.m + 1, 0).getDate();
      let h = '<span aria-hidden="true"></span>'.repeat(lead);
      for (let d = 1; d <= count; d++) {
        const dt = new Date(cal.y, cal.m, d), k = dkey(dt), sun = dt.getDay() === 0;
        const name = dt.toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' }) + (sun ? ', closed' : k === today ? ', today' : '');
        h += `<button type="button" class="day${sun ? ' sun' : ''}${k === today ? ' today' : ''}" data-f="date" data-v="${k}" aria-pressed="${k === B.date}"${bookable(dt) ? '' : ' disabled'} aria-label="${name}">${d}</button>`;
      }
      const days = $('#calDays');
      days.innerHTML = h;
      if (!motion) return;
      if (dir) days.animate([{ transform: `translateX(${dir * 26}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 460, easing: EASE });
      $$('.day', days).forEach((b, i) => b.animate([{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 90 + i * 10, easing: 'cubic-bezier(.2,1.3,.4,1)', fill: 'backwards' }));
    }
    $('#calPrev').addEventListener('click', () => { const d = new Date(cal.y, cal.m - 1, 1); cal = { y: d.getFullYear(), m: d.getMonth() }; renderCal(-1); });
    $('#calNext').addEventListener('click', () => { const d = new Date(cal.y, cal.m + 1, 1); cal = { y: d.getFullYear(), m: d.getMonth() }; renderCal(1); });

    /* location: type it, or tap a place and it types itself */
    let typeT = 0;
    function onLoc() {
      B.location = locIn.value;
      $$('[data-loc]', form).forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.loc === locIn.value.trim())));
      where(); after();
    }
    function typeLoc(text) {
      clearInterval(typeT);
      if (!motion) { locIn.value = text; onLoc(); return; }
      let i = 0;
      typeT = setInterval(() => { locIn.value = text.slice(0, ++i); onLoc(); if (i >= text.length) clearInterval(typeT); }, Math.max(16, 260 / text.length));
    }
    locIn.addEventListener('input', () => { clearInterval(typeT); onLoc(); });

    /* the optional note opens and closes */
    noteWrap.inert = true;
    noteBtn.addEventListener('click', () => {
      const open = noteBtn.getAttribute('aria-expanded') !== 'true';
      noteBtn.setAttribute('aria-expanded', String(open));
      noteWrap.classList.toggle('is-open', open);
      noteWrap.inert = !open;
      if (open) setTimeout(() => noteIn.focus({ preventScroll: true }), motion ? 280 : 0);
    });
    noteIn.addEventListener('input', () => { B.details = noteIn.value; });

    /* contact fields */
    function fieldState(k) {
      const inp = FLD[k], f = inp.closest('.fld'), good = ok(k), bad = !good && (tried || (touched[k] && !!inp.value.trim()));
      f.classList.toggle('is-ok', good);
      f.classList.toggle('is-bad', bad);
      inp.setAttribute('aria-invalid', String(bad));
      if (bad) inp.setAttribute('aria-describedby', $('.fld-err', f).id); else inp.removeAttribute('aria-describedby');
    }
    function fmtPhone(v) {
      const d = v.replace(/\D/g, '');
      const m = /^639\d{9}$/.test(d) ? d.slice(2) : /^09\d{9}$/.test(d) ? d.slice(1) : /^9\d{9}$/.test(d) ? d : '';
      return m ? `+63 ${m.slice(0, 3)} ${m.slice(3, 6)} ${m.slice(6)}` : v.trim();
    }
    Object.entries(FLD).forEach(([k, inp]) => {
      inp.addEventListener('input', () => { B[k] = inp.value; fieldState(k); nextLabel(); });
      inp.addEventListener('blur', () => {
        touched[k] = true;
        if (k === 'phone' && inp.value.trim()) { inp.value = fmtPhone(inp.value); B.phone = inp.value; }
        fieldState(k); nextLabel();
      });
    });

    /* clicks: answers, places, the rail; a ripple from wherever you pressed */
    form.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('.opt, .chip');
      if (!b || !motion) return;
      const r = b.getBoundingClientRect();
      b.style.setProperty('--rx', (e.clientX - r.left).toFixed(0) + 'px');
      b.style.setProperty('--ry', (e.clientY - r.top).toFixed(0) + 'px');
      b.classList.remove('rip'); void b.offsetWidth; b.classList.add('rip');
    });
    form.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.f) set(b.dataset.f, b.dataset.v);
      else if (b.dataset.loc) typeLoc(b.dataset.loc);
      else if (b.dataset.go) go(+b.dataset.go);
    });
    tkRows.forEach((r) => r.addEventListener('click', () => { if (!r.disabled) go(+r.dataset.go); }));
    btnBack.addEventListener('click', () => go(step - 1));
    form.addEventListener('submit', (e) => { e.preventDefault(); next(); });
    document.addEventListener('bk:service', (e) => { if (!done && svc(e.detail)) set('service', e.detail); });

    $('#bkAgain').addEventListener('click', () => {
      Object.keys(B).forEach((k) => { B[k] = ''; });
      Object.keys(touched).forEach((k) => { delete touched[k]; });
      done = false; tried = false; reached = 1;
      showErr('');
      $$('[data-f], [data-loc]', form).forEach((b) => b.setAttribute('aria-pressed', 'false'));
      [locIn, noteIn, ...Object.values(FLD)].forEach((i) => { i.value = ''; });
      $$('.fld', form).forEach((f) => f.classList.remove('is-ok', 'is-bad'));
      noteBtn.setAttribute('aria-expanded', 'false'); noteWrap.classList.remove('is-open'); noteWrap.inert = true;
      $('#bkSvcDesc').hidden = true;
      times.classList.add('is-off'); times.inert = true;
      $('#bkDateLong').textContent = 'Pick a date first';
      cal = firstMonth();
      tkTitle.textContent = 'Your request';
      ticket(); where(); recap();
      go(1);
    });

    /* first paint */
    times.inert = true;
    where(); recap(); ticket(); reveal(true); ui();
    if ('ResizeObserver' in window) new ResizeObserver(remeasure).observe($('#consult'));
    const cs = $('#consult');
    if (motion && 'IntersectionObserver' in window) {
      const io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) { cs.classList.add('is-in'); io.disconnect(); } }, { threshold: .1 });
      io.observe(cs);
    } else cs.classList.add('is-in');
  });

  /* ---------- shared by the parts below ---------- */
  const escH = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const EASE_O = 'cubic-bezier(.16,1,.3,1)';
  let rmT2 = 0;
  const reMeasure = () => { clearTimeout(rmT2); rmT2 = setTimeout(measure, 160); };

  /* ---------- services: tap a word to see the full description and what's included (the live Services page text) ---------- */
  safely(function services() {
    const SV = {"vertical-construction": ["Vertical Construction", "Our main service. We build multi-storey residential and commercial structures, handling structural works, formworks, partitions and finishing under one team.", ["Carpentry Works", "Wall Partitions", "Painting Works", "Glass & Aluminum Installation", "Structural Works", "Form Works"]], "residential-construction": ["Residential Construction", "From single-family homes to multi-story residential buildings, we manage the full build — from groundbreaking to final handover. We use quality materials, trusted subcontractors, and tight project management to deliver on time.", ["Housing Projects", "Civil & Architectural Works", "Structural Works", "Masonry Works", "Roofing Works", "Electrical & Plumbing Works", "Finishing Works", "Turnover & Handover"]], "ground-up-construction": ["Ground-Up Construction", "We handle complete construction from bare land to fully built structure. Our team coordinates every phase — site preparation, structural work, MEP systems, and interior finishing — under one roof for seamless execution.", ["Site Preparation & Excavation", "Formworks", "Rebar Works", "Concrete & Structural Works", "MEP Systems Installation", "Glass & Aluminum Installation", "Exterior & Interior Finishing"]], "allied-services": ["Collaborations & Allied Services", "Working with trusted partner trades, we deliver the electrical and plumbing systems your building needs, coordinated with our design and construction teams.", ["Electrical Works", "Plumbing Works"]], "architectural-design": ["Architectural Design", "Our architects deliver comprehensive building plans that meet local codes, reflect your design vision, and serve as the precise blueprint for your construction team. We specialize in both residential and commercial projects.", ["Site Analysis", "Schematic Design", "Floor Plans & Elevations", "3D Architectural Visualization", "Design Development", "Permit-ready Documentation", "Construction Drawings"]], "engineering-design": ["Engineering Design", "Structural integrity is non-negotiable. Our civil and structural engineers design systems that are safe, efficient, and built to last — coordinating with architects to ensure every design is buildable and code-compliant.", ["Structural Analysis & Design", "Foundation & Load Calculations", "Electrical Systems Design", "Mechanical Systems Design", "Plumbing & Sanitary Design", "Code Compliance & Safety Checks"]], "interior-design": ["Interior Design", "We craft interior spaces that balance aesthetics with function — transforming bare units into fully personalized living environments. From concept boards to construction-ready design plans, our interior designers handle every detail.", ["Space Assessment", "Design Conceptualization", "Space Planning", "Style Guide / Mood Board", "Material & Finish Selection", "Furniture & Lighting Design", "3D Visualization", "Working Drawings"]], "interior-renovation": ["Interior Renovation", "We bring new life to existing spaces through precision renovation work. Whether it's a condo unit, clinic, or commercial space, our team handles the full scope — from demolition to finishing — with minimal disruption.", ["Site Inspection", "Demolition & Hauling", "Masonry Works", "Ceiling & Wall Partitions", "Tile & Flooring Works", "Carpentry & Cabinetry", "Painting Works", "Final Cleaning & Turnover"]], "commercial-renovation": ["Commercial Renovation", "We specialize in transforming commercial spaces — offices, clinics, retail stores, and multi-use buildings. Our commercial renovation team delivers polished results that reflect your brand and serve your customers.", ["Office Fit-outs", "Retail & Storefront Works", "Clinic & Healthcare Spaces", "Multi-use Building Renovation", "Glass & Aluminum Installation", "Signage & Branding Integration", "Brand-aligned Design Execution"]]};
    const GROUPS = { design: ['architectural-design'], engineer: ['engineering-design'], build: ['vertical-construction', 'residential-construction', 'ground-up-construction', 'allied-services'], interiors: ['interior-design'], renovate: ['interior-renovation', 'commercial-renovation'] };
    const TAB = { 'allied-services': 'Electrical & Plumbing' };
    const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
    const pane = (id) => {
      const [t, d, inc] = SV[id];
      return `<div class="wd-svc"><div><h3>${escH(t)}</h3><p>${escH(d)}</p><button type="button" class="wd-go" data-book="${id}">Book this service ${ARROW}</button></div>` +
        `<div><p class="wd-lab">What's included</p><ul class="wd-inc">${inc.map((x) => `<li>${escH(x)}</li>`).join('')}</ul></div></div>`;
    };
    const pop = (box, delay) => { if (motion) $$('.wd-inc li', box).forEach((c, i) => c.animate([{ opacity: 0, transform: 'translateY(10px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: delay + i * 45, easing: EASE_O, fill: 'backwards' })); };
    $$('.wd').forEach((li) => {
      const g = li.dataset.g, ids = GROUPS[g], body = $('.wd-body', li), more = $('.wd-more', li), btn = $('.wd-btn', li);
      if (ids.length > 1) {
        body.innerHTML = `<div class="wd-tabs" role="tablist" aria-label="${escH($('span', btn).textContent)} services">` +
          ids.map((id, i) => `<button type="button" class="wd-tab" role="tab" id="wdt-${id}" aria-controls="wdp-${g}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-id="${id}">${escH(TAB[id] || SV[id][0])}</button>`).join('') +
          `</div><div class="wd-pane" id="wdp-${g}" role="tabpanel" aria-labelledby="wdt-${ids[0]}">${pane(ids[0])}</div>`;
        const tabs = $$('.wd-tab', body), pn = $('.wd-pane', body);
        const pick = (tab, focus) => {
          if (tab.getAttribute('aria-selected') === 'true') return;
          tabs.forEach((t) => { const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
          pn.setAttribute('aria-labelledby', tab.id);
          pn.innerHTML = pane(tab.dataset.id);
          if (focus) tab.focus();
          if (motion) pn.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: EASE_O });
          pop(pn, 120);
        };
        tabs.forEach((t, i) => {
          t.addEventListener('click', () => pick(t));
          t.addEventListener('keydown', (e) => {
            const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (k) { e.preventDefault(); pick(tabs[(i + k + tabs.length) % tabs.length], true); }
          });
        });
      } else body.innerHTML = pane(ids[0]);
      btn.addEventListener('click', (e) => {
        // a tap on the photo (once it has opened in the line) pops it out whole, like the project photos
        const ph = e.target.closest('.wd-p');
        if (ph && ph.getBoundingClientRect().width > 40) { if (P.card === ph && P.locked) closePeek(); else openPeek(ph, true); return; }
        const open = !li.classList.contains('is-open');
        li.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', String(open));
        more.inert = !open;
        if (!open) return;
        pop(more, 300);
        setTimeout(() => {
          const r = more.getBoundingClientRect(), over = r.bottom - (innerHeight - 24);
          if (over > 0) scrollBy({ top: Math.min(over, r.top - 150), behavior: motion ? 'smooth' : 'auto' });
        }, motion ? 720 : 0);
      });
    });
    // "Book this service" fills the service in the form below, then goes there
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-book]');
      if (!b) return;
      document.dispatchEvent(new CustomEvent('bk:service', { detail: b.dataset.book }));
      scrollTo({ top: docTop($('#bk')) - 96, behavior: motion ? 'smooth' : 'auto' });
    });
  });

  /* ---------- questions people ask first (the live FAQ, word for word) ---------- */
  safely(function faq() {
    const FAQS = [["How long does a typical project take?", "Project timelines vary based on scope. Interior design projects typically take 4–8 weeks, while full residential construction can take 3–6 months. We provide a detailed schedule during your consultation."], ["Is the initial consultation really free?", "Yes! Your first consultation with us is completely free and no-obligation. We'll discuss your project, understand your vision, and give you a clear picture of how we can help — before any commitment."], ["Can I see the design before construction starts?", "Absolutely. We provide detailed design plans, floor layouts, and visual references for your approval before any construction work begins. Your sign-off is required before we proceed."], ["Do you handle building permits?", "Yes, we assist with the permit application process. Our licensed architect ensures all plans are compliant with local building codes and ordinances in the Philippines."], ["What areas do you serve?", "We are based in Quezon City and primarily serve Metro Manila and nearby provinces. We have also completed projects in other regions — contact us to discuss your location."], ["How much does it cost to start?", "Costs depend on project scope, materials, and timeline. We offer solutions for a range of budgets. Book a free consultation and we'll provide a tailored quote at no cost to you."]];
    const list = $('#faqList'), sec = $('#faq');
    list.innerHTML = FAQS.map(([q, a], i) => `<div class="fq" style="--i:${i}"><h3><button type="button" class="fq-q" id="fqq${i}" aria-expanded="false" aria-controls="fqa${i}">${escH(q)}<span class="plus fq-i" aria-hidden="true"></span></button></h3>` +
      `<div class="fq-a" id="fqa${i}" role="region" aria-labelledby="fqq${i}" inert><div><p>${escH(a)}</p></div></div></div>`).join('');
    list.addEventListener('click', (e) => {
      const b = e.target.closest('.fq-q');
      if (!b) return;
      const f = b.closest('.fq'), open = !f.classList.contains('is-open');
      f.classList.toggle('is-open', open);
      b.setAttribute('aria-expanded', String(open));
      $('.fq-a', f).inert = !open;
    });
    if (motion && 'IntersectionObserver' in window) {
      const io2 = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { sec.classList.add('is-in'); io2.disconnect(); } }, { threshold: .12 });
      io2.observe(sec);
    } else sec.classList.add('is-in');
  });

  // open panels change the page's height: re-measure the pinned scenes after them
  if ('ResizeObserver' in window) { const ro2 = new ResizeObserver(reMeasure); ro2.observe($('#services')); ro2.observe($('#faq')); }

  /* ---------- the Messenger button steps aside while the booking form (which has its own) is on screen ---------- */
  const msgr = $('#msgr');
  if ('IntersectionObserver' in window) new IntersectionObserver((en) => en.forEach((x) => msgr.classList.toggle('is-away', x.isIntersecting && x.intersectionRatio > 0)), { rootMargin: '0px 0px -30% 0px' }).observe($('#consult'));

  /* ---------- old links from the four-page site (#/book, #/services, #/projects, #/home, #appointment) land on the matching part ---------- */
  function oldLink() {
    const id = oldLinkTarget(location.hash);
    if (!id) return;
    history.replaceState(null, '', id === 'top' ? location.pathname + location.search : '#' + id);
    const go = () => { const el = id === 'top' ? null : document.getElementById(id); scrollTo({ top: el ? docTop(el) : 0, behavior: 'instant' }); };
    if (!root.classList.contains('is-loading')) { requestAnimationFrame(go); return; }
    const mo = new MutationObserver(() => { if (!root.classList.contains('is-loading')) { mo.disconnect(); requestAnimationFrame(go); } });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
  }
  oldLink();
  addEventListener('hashchange', oldLink);
})(typeof window !== 'undefined' ? window : this);
