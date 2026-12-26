// ════════════════════════════════════════════════════════════════════
// MORNING PROGRESS REPORT (0149) — TIMERS AT THE SAME MOMENT, REAL POSTGRESQL
//   npm run test:sql
// A throwaway PostgreSQL (embedded-postgres) with 0149 VERBATIM. The timer can
// wake the function twice at once. Six callers then open the report and take
// steps together: there must be one report, each site's PDF made once and each
// email part sent once. Nothing here talks to the live database.
// ════════════════════════════════════════════════════════════════════
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SETUP, LIVE_TIME_OUT, M149 } from './mp_base.mjs';

const ROUNDS = 20, CALLERS = 6;
let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ok  ' + name); } else { failed++; console.log('  FAIL ' + name + '\n       ' + detail); }
}
const OWNER = '22222222-2222-4222-8222-222222222222';
const SITES = [1, 2, 3].map((n) => '00000000-0000-4000-8000-00000000006' + n);
const SEVEN = '2026-12-24 07:00+08';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dacs-mp-pg-'));
const port = 55000 + Math.floor(Math.random() * 4000);
const server = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password: 'pw', port, persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {} });
const cfg = { host: 'localhost', port, user: 'postgres', password: 'pw', database: 'postgres' };

console.log('\nMorning progress report — timers at the same moment (0149 on PostgreSQL)');
await server.initialise();
await server.start();
const clients = [];
const connect = async () => { const c = new pg.Client(cfg); await c.connect(); clients.push(c); return c; };
try {
  const admin = await connect();
  await admin.query(SETUP);
  await admin.query(LIVE_TIME_OUT);
  await admin.query(M149());
  for (const [i, id] of SITES.entries()) await admin.query('insert into folders (id, owner_id, name) values ($1, $2, $3)', [id, OWNER, 'Site ' + (i + 1)]);
  const callers = [];
  for (let i = 0; i < CALLERS; i++) { const c = await connect(); await c.query('set role service_role'); callers.push(c); }

  const wrong = { reports: [], pdfs: [], emails: [], unsent: [], errors: [] };
  for (let round = 1; round <= ROUNDS; round++) {
    await admin.query('delete from mp_runs; delete from attendance_records; delete from mp_settings;');
    await admin.query(`insert into mp_settings (owner_id, is_on, email_to, turned_on_at) values ($1, true, '{a@x.test}', '2026-12-24 06:00+08')`, [OWNER]);
    for (const id of SITES) {
      await admin.query(`insert into attendance_records (owner_id, worker_id, worker_name, worker_position, work_date, status, timeout_at, timeout_received_at,
          timeout_project_system, timeout_folder_id, timeout_photo_path)
        values ($1, gen_random_uuid(), 'Worker', 'Mason', '2026-12-23', 'complete', '2026-12-23 17:00+08', '2026-12-23 17:00+08', 'pc', $2, 'p')`, [OWNER, id]);
    }
    const pdfs = [], emails = [];
    // What the function does on each call. 10 MB a PDF: three sites need three emails.
    await Promise.all(callers.map(async (c) => {
      for (let k = 0; k < 12; k++) {
        try {
          await c.query('select mp_open($1::timestamptz)', [SEVEN]);
          const step = (await c.query('select mp_claim($1::timestamptz) j', [SEVEN])).rows[0].j;
          if (step && step.kind === 'site') {
            pdfs.push(step.site.seq);
            await c.query('select mp_site_done($1::bigint, $2, $3, $4, 10000000)', [step.run.run_id, step.site.seq, 'x', 'y']);
          } else if (step) {
            emails.push(step.part);
            await c.query('select mp_sent($1::bigint, $2, $3)', [step.run.run_id, step.part, step.parts]);
          }
        } catch (e) { wrong.errors.push(`round ${round}: ${e.message}`); }
      }
    }));
    const run = (await admin.query('select count(*)::int as n, min(status) as status from mp_runs')).rows[0];
    if (run.n !== 1) wrong.reports.push(`round ${round}: ${run.n}`);
    if (pdfs.sort().join() !== '1,2,3') wrong.pdfs.push(`round ${round}: ${pdfs}`);
    if (emails.sort().join() !== '1,2,3') wrong.emails.push(`round ${round}: ${emails}`);
    if (run.status !== 'sent') wrong.unsent.push(`round ${round}: ${run.status}`);
  }
  const none = (k) => [wrong[k].length === 0, wrong[k].slice(0, 5).join(' | ')];
  check(`${CALLERS} callers, ${ROUNDS} mornings: always one report`, ...none('reports'));
  check('each site\'s PDF is taken by one caller only', ...none('pdfs'));
  check('each email part is sent once', ...none('emails'));
  check('every report is finished as sent', ...none('unsent'));
  check('no caller gets an error', ...none('errors'));
} finally {
  for (const c of clients) await c.end().catch(() => {});
  await server.stop();
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
