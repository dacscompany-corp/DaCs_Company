// Runs the REAL js/client-management-app.js (one file, two live portals) on the pretend page of
// pm-admin-sandbox.js, signed in as a client or a partner. `root` picks another copy of the files.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeEl } = require('./pm-admin-sandbox.js');
const { makeDb } = require('./fake-db.js');

function loadPortal({ mode = 'partner', email = 'one@x.test', data = {}, root = path.join(__dirname, '..', '..') } = {}) {
  const els = new Map(), printed = [], fake = makeDb(data);
  const el = (id) => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };
  const document = { getElementById: el, querySelector: (s) => el('qs:' + s), querySelectorAll: () => [], addEventListener() {},
                     createElement: (t) => makeEl('new:' + t), body: makeEl('body'), head: makeEl('head') };
  const ctx = { console, document, setTimeout, clearTimeout, Intl, Date, Math, JSON, Promise, Number, String, Array, Object, isNaN, parseFloat, parseInt,
                navigator: { userAgent: 'node' }, location: { origin: 'http://test' }, alert() {}, confirm: () => true, innerWidth: 1280,
                localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, db: fake.db, auth: { onAuthStateChanged() {} },
                CM_PORTAL_MODE: mode, firebase: { firestore: { FieldValue: { serverTimestamp: () => 'TS' } } } };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  ctx.open = () => ({ document: { write(h) { printed.push(h); }, close() {} }, focus() {}, print() {} });
  vm.createContext(ctx);
  for (const f of ['company-branch.js', 'print-utils.js', 'client-management-app.js']) {
    const file = path.join(root, 'js', f);
    if (fs.existsSync(file)) vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: f });
  }
  const run = (code) => vm.runInContext(code, ctx);
  return { ctx, el, els, fake, printed, run,
           signIn: () => ctx.cmLoadProjectData({ uid: 'u-' + mode, email }), open: (id) => ctx.cmLoadProjectDetails(id) };
}
module.exports = { loadPortal };
