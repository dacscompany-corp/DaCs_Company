// Everything a person can read on Project Management → Daily Expenses right now: the
// fixed words of admin.html, with what js/pm-admin.js put into the parts that have an id
// (and tooltips, titles and labels). Parts a company branch hides are left out for a branch.
'use strict';
const VOID = /^(input|br|hr|img|path|circle|line|polyline)$/i;
const ATTRS = ['title', 'aria-label', 'placeholder', 'data-tip', 'data-tip-title'];
const plain = (h) => String(h).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const attrsOf = (tag) => ATTRS.map((a) => (new RegExp('\\s' + a + '="([^"]*)"').exec(tag) || [])[1]).filter(Boolean);
function panel(html) {
  const a = html.indexOf('<div class="pm-ws-panel" id="ws-panel-week">'), b = html.indexOf('</div><!-- /ws-panel-week -->', a);
  if (a < 0 || b < 0) throw new Error('SLICE NOT FOUND: #ws-panel-week in admin.html');
  return html.slice(a, b).replace(/<!--[\s\S]*?-->/g, ' ');
}
// els = the sandbox's recorded elements (id → element).
function weekWords(html, els, branch) {
  const src = panel(html), out = [], stack = [];
  let skip = 0;                       // depth inside a part that is hidden or was replaced
  for (const m of src.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (m[4] !== undefined) { if (!skip) out.push(m[4]); continue; }
    if (m[1]) { if (stack.pop()) skip--; continue; }
    const id = (/\bid="([^"]+)"/.exec(m[3]) || [])[1], e = id && els.get(id);
    const hidden = branch && /data-pm-client-only/.test(m[3]);
    let stop = hidden;
    if (!skip && !hidden) {
      out.push(...attrsOf(m[3]).map((v) => (e && e.attrs && e.attrs['data-tip'] !== undefined && m[3].includes('data-tip="' + v) ? e.attrs['data-tip'] : v)));
      if (e && e.innerHTML) { out.push(plain(e.innerHTML), ...[...e.innerHTML.matchAll(/<[^>]+>/g)].flatMap((t) => attrsOf(t[0]))); stop = true; }
      else if (e && e.textContent !== '') { out.push(String(e.textContent)); stop = true; }
    }
    if (!VOID.test(m[2])) { stack.push(stop); if (stop) skip++; }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
module.exports = { weekWords, panel, plain };
