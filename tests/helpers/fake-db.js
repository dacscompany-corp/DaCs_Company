// A pretend database for the browser files, in the shape js/supabase-config.js gives them.
// makeDb({ 'constructionProjects': [{ id, ...}], 'constructionProjects/p1/weeklyBills': [...] })
// Filters are honoured. `log` holds every read and write: ['get', path, 'field==value'], ['update', path, data] …
// db.fail(path) makes the reads of that path fail.
'use strict';
function makeDb(seed = {}) {
  const store = new Map(Object.entries(seed).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]));
  const log = [], failing = new Set();
  let n = 0;
  const rows = (p) => { if (!store.has(p)) store.set(p, []); return store.get(p); };
  const snapDoc = (p, r) => ({ id: r.id, exists: true, ref: docRef(p, r.id), data: () => { const { id, ...rest } = JSON.parse(JSON.stringify(r)); return rest; } });
  const docRef = (p, id) => ({
    id,
    collection: (sub) => query(p + '/' + id + '/' + sub),
    get: async () => { log.push(['get', p + '/' + id]); const r = rows(p).find((x) => x.id === id); return r ? snapDoc(p, r) : { exists: false, id, data: () => undefined }; },
    update: async (d) => { log.push(['update', p + '/' + id, d]); const r = rows(p).find((x) => x.id === id); if (r) Object.assign(r, d); },
    set: async (d) => { log.push(['set', p + '/' + id, d]); rows(p).push({ id, ...d }); },
    delete: async () => { log.push(['delete', p + '/' + id]); store.set(p, rows(p).filter((x) => x.id !== id)); },
  });
  function query(p, wheres = []) {
    const hit = (r) => wheres.every(([f, op, v]) => op === 'in' ? v.includes(r[f]) : op === '==' ? r[f] === v : true);
    const read = async () => {
      log.push(['get', p, wheres.map(([f, op, v]) => f + op + v).join('&')]);
      if (failing.has(p)) throw new Error(p + ' is down');
      const docs = rows(p).filter(hit).map((r) => snapDoc(p, r));
      return { docs, empty: !docs.length, size: docs.length, forEach: (f) => docs.forEach(f) };
    };
    return {
      where: (f, op, v) => query(p, [...wheres, [f, op, v]]),
      orderBy: () => query(p, wheres), limit: () => query(p, wheres),
      get: read,
      onSnapshot: (ok) => { read().then(ok, () => {}); return () => {}; },
      doc: (id) => docRef(p, id || 'new' + (++n)),
      add: async (d) => { const id = 'new' + (++n); log.push(['add', p, d]); rows(p).push({ id, ...d }); return docRef(p, id); },
    };
  }
  return { db: { collection: (name) => query(name), batch: () => ({ set() {}, update() {}, delete() {}, commit: async () => {} }) },
           store, log, rows, fail: (p) => failing.add(p),
           writes: () => log.filter((l) => l[0] !== 'get'), reads: (p) => log.filter((l) => l[0] === 'get' && l[1] === p) };
}
// The same rows as window.sbClient gives them: .from(table).select().order().in().range(), 1,000 a page.
const snake = (k) => k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
function makeSb(fake, tables) {
  const calls = [], down = new Set();
  return { calls, fail: (t) => down.add(t), from(table) {
    const c = { table, cols: '', in: null, range: null }; calls.push(c);
    const q = {
      select: (cols) => { c.cols = cols; return q; }, order: () => q,
      in: (f, v) => { c.in = [f, Array.from(v)]; return q; },
      range: async (a, b) => {
        c.range = [a, b];
        if (down.has(table)) return { data: null, error: { message: table + ' is down' } };
        const rows = tables[table](fake).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v])))
          .filter((r) => !c.in || c.in[1].includes(r[c.in[0]]));
        return { data: rows.slice(a, Math.min(b + 1, a + 1000)), error: null };
      },
    };
    return q;
  } };
}
// Every project's bills as the weekly_bills table holds them.
const allBills = (fake) => [...fake.store.entries()].filter(([k]) => /^constructionProjects\/[^/]+\/weeklyBills$/.test(k))
  .flatMap(([k, rows]) => rows.map((r) => ({ projectId: k.split('/')[1], ...r })));
module.exports = { makeDb, makeSb, allBills };
