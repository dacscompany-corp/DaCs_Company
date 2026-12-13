// ════════════════════════════════════════════════════════════════════
// BOOKING (index.html booking form + admin.html) — public appointment request.
//
// Everything here is screen-free: tests/booking.test.js requires this file in
// Node, admin.html loads it so admin computes the reference code and schedule
// text with the very same functions, and js/home.js draws the form and calls
// submitRequest() to save.
//
// Saving is a plain insert with NO read-back. The public may insert
// appointments but not select them (RLS), and insert().select() — which is
// what db.collection().add() does — makes Postgres reject the whole insert.
// ════════════════════════════════════════════════════════════════════
(function (root) {
  'use strict';

  const MEETINGS = [
    { id: 'office', label: 'Office visit', sub: 'Meet us in Quezon City' },
    { id: 'site',   label: 'Site visit',   sub: 'We visit your property' },
    { id: 'online', label: 'Online call',  sub: 'Video call from anywhere' }
  ];
  const PROPERTIES = ['Condominium unit', 'House', 'Apartment / multi-storey building', 'Commercial space'];
  const BUDGETS = ['Below ₱500K', '₱500K – ₱1M', '₱1M – ₱3M', '₱3M – ₱10M', '₱10M and above', 'Not sure yet'];
  const LOCS = ['Quezon City', 'Makati', 'Taguig', 'Pasig', 'Manila', 'Outside Metro Manila'];
  const TIMES = ['9:00 AM', '10:30 AM', '1:00 PM', '2:30 PM', '4:00 PM'];
  const STEP_TITLES = ['Consultation', 'Your project', 'Schedule', 'Contact details'];
  const EMPTY = { meeting: '', service: '', property: '', budget: '', location: '', details: '',
    date: '', time: '', name: '', email: '', phone: '' };

  const pad = (n) => String(n).padStart(2, '0');
  const trim = (v) => String(v == null ? '' : v).trim();

  // Local Y-M-D — never toISOString(): PH is UTC+8 and that rolls back a day.
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDateKey(k) { const p = String(k).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }

  function bookingWindow(today) {
    const t = startOfDay(today);
    const min = new Date(t); min.setDate(min.getDate() + 1);
    const max = new Date(t); max.setMonth(max.getMonth() + 3);
    return { min, max };
  }

  function isBookable(d, today) {
    const w = bookingWindow(today), x = startOfDay(d);
    return x >= w.min && x <= w.max && x.getDay() !== 0;
  }

  function monthCells(y, m, today, selectedKey) {
    const lead = (new Date(y, m, 1).getDay() + 6) % 7;       // Monday-first
    const days = new Date(y, m + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push({ blank: true });
    for (let d = 1; d <= days; d++) {
      const dt = new Date(y, m, d), key = dateKey(dt);
      cells.push({ day: d, key, disabled: !isBookable(dt, today), selected: key === selectedKey });
    }
    return cells;
  }

  function canShowMonth(y, m, today) {
    const first = new Date(y, m, 1);
    return first >= new Date(today.getFullYear(), today.getMonth(), 1) && first <= bookingWindow(today).max;
  }

  function validateStep(step, b) {
    if (step === 1) {
      if (!b.meeting) return 'Choose how you would like to meet.';
      if (!b.service) return 'Select the service you need.';
    }
    if (step === 2) {
      if (!b.property) return 'Select your property type.';
      if (!b.budget) return 'Select an estimated budget.';
      if (!trim(b.location)) return 'Tell us where the property is.';
    }
    if (step === 3) {
      if (!b.date) return 'Pick a preferred date.';
      if (!b.time) return 'Pick a preferred time.';
    }
    if (step === 4) {
      if (!trim(b.name) || !trim(b.email) || !trim(b.phone)) return 'Please complete all required fields.';
      if (!/^\S+@\S+\.\S+$/.test(trim(b.email))) return 'Please enter a valid email address.';
    }
    return '';
  }

  function buildRow(id, b) {
    return {
      id,
      fullname: trim(b.name),
      email: trim(b.email),
      contact: trim(b.phone),
      service: b.service,
      message: trim(b.details),
      meeting_type: b.meeting,
      property_type: b.property,
      budget: b.budget,
      location: trim(b.location),
      preferred_date: b.date,
      preferred_time: b.time,
      status: 'pending'
    };
  }

  function refCode(id) { return 'DACS-' + String(id || '').replace(/-/g, '').slice(0, 6).toUpperCase(); }

  function meetingLabel(id) {
    const m = MEETINGS.find((x) => x.id === id);
    return m ? m.label : (id || '');
  }

  function formatPreferred(key, time) {
    if (!key) return time || '';
    const s = parseDateKey(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    return time ? s + ' · ' + time : s;
  }

  function summaryRows(b, serviceLabel) {
    return [
      ['Meeting', meetingLabel(b.meeting)],
      ['Service', serviceLabel || ''],
      ['Property', b.property],
      ['Budget', b.budget],
      ['Location', trim(b.location)],
      ['Schedule', formatPreferred(b.date, b.time)]
    ];
  }

  const ERR_SAVE = "Sorry, we couldn't send your request. Please try again or message us on Messenger.";

  function uuid() {
    const c = root.crypto || (typeof globalThis !== 'undefined' && globalThis.crypto);
    if (c && c.randomUUID) return c.randomUUID();
    const b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function report(message, stack) {
    if (typeof _dacsReportError === 'function') {
      _dacsReportError('error', 'Appointment submit failed: ' + message, 'js/booking.js', 0, 0, stack);
    }
  }

  // Saves one request. Plain insert, no read-back (see the note at the top).
  // Resolves { id, ref }; rejects — after reporting — when the save did not happen.
  async function submitRequest(b, client) {
    for (let step = 1; step <= 4; step++) {
      const msg = validateStep(step, b);
      if (msg) throw new Error(msg);
    }
    const db = client || (client === undefined && typeof sb !== 'undefined' ? sb : null);
    if (!db) { report('the booking service did not load'); throw new Error(ERR_SAVE); }
    const id = uuid();
    let res;
    try { res = await db.from('appointments').insert(buildRow(id, b)); }
    catch (e) { report((e && e.message) || String(e), e && e.stack); throw new Error(ERR_SAVE); }
    if (res && res.error) { report(res.error.message || String(res.error)); throw new Error(ERR_SAVE); }
    return { id, ref: refCode(id) };
  }

  const api = { MEETINGS, PROPERTIES, BUDGETS, LOCS, TIMES, STEP_TITLES, EMPTY, ERR_SAVE,
    dateKey, parseDateKey, bookingWindow, isBookable, monthCells, canShowMonth, validateStep,
    buildRow, refCode, meetingLabel, formatPreferred, summaryRows, uuid, submitRequest };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DacsBooking = api;
})(typeof window !== 'undefined' ? window : this);
