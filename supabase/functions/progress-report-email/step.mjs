// ════════════════════════════════════════════════════════════════════
// Morning Progress Report (0149) — one step. The database decides what the
// next step is (mp_claim): one site's PDF, or one email. This does it and says
// how it went. The database client, the PDF drawing and the mail sender are
// passed in, so tests/progress-report-email.test.js runs this very code.
//
//   admin     a supabase-js client with the service key
//   drawSite  (run, site, photos: Map<path, Uint8Array | null>) → PDF bytes
//   openMail  () → a nodemailer transport
// ════════════════════════════════════════════════════════════════════
import { mailError, runMail, siteFileName } from "./doc.mjs";

const REPORTS = 'mp-reports';

async function download(admin, bucket, path) {
  try {
    const { data, error } = await admin.storage.from(bucket).download(path);
    return error || !data ? null : new Uint8Array(await data.arrayBuffer());
  } catch (_e) { return null; }
}

export async function oneStep({ admin, drawSite, openMail, gmailUser }) {
  const rpc = async (name, args) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new Error(name + ': ' + error.message);
    return data;
  };
  await rpc('mp_open');
  const step = await rpc('mp_claim');
  if (!step) {
    await removeOldFiles(admin, rpc);
    return { did: 'nothing', more: false };
  }
  const run = step.run.run_id;
  try {
    if (step.kind === 'site') await siteStep(step, { admin, drawSite, rpc });
    else await emailStep(step, { admin, openMail, gmailUser, rpc });
    return { did: step.kind, more: true };
  } catch (e) {
    const why = mailError(e);
    if (step.kind === 'site') await rpc('mp_site_failed', { p_run: run, p_seq: step.site.seq, p_error: why });
    else await rpc('mp_failed', { p_run: run, p_error: why });
    return { did: step.kind, more: true, failed: true };
  }
}

// A photo that cannot be fetched is tried twice, and the whole site again on the next try. Only from the third
// try on (about 12 minutes later) is it left blank, so a short hiccup of the storage never blanks a photo for good.
async function siteStep({ run, site, attempt }, { admin, drawSite, rpc }) {
  const paths = site.trades.flatMap((t) => t.people.flatMap((p) => p.photos));
  const photos = new Map();
  for (let i = 0; i < paths.length; i += 6) {                           // six at a time, kept in order
    const some = paths.slice(i, i + 6);
    const got = await Promise.all(some.map(async (p) => (await download(admin, 'attendance', p)) || (await download(admin, 'attendance', p))));
    some.forEach((p, k) => photos.set(p, got[k]));
  }
  const missing = paths.filter((p) => !photos.get(p)).length;
  if (missing && attempt < 3) throw new Error(missing + (missing === 1 ? ' photo' : ' photos') + ' could not be loaded');
  const bytes = await drawSite(run, site, photos);
  const path = run.run_id + '/' + site.seq + '.pdf';
  const { error } = await admin.storage.from(REPORTS).upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (error) throw new Error('Could not save the PDF: ' + error.message);
  await rpc('mp_site_done', { p_run: run.run_id, p_seq: site.seq, p_path: path, p_name: siteFileName(run, site), p_bytes: bytes.length });
}

async function emailStep(step, { admin, openMail, gmailUser, rpc }) {
  const files = [];
  for (const f of step.files) {
    const bytes = (await download(admin, REPORTS, f.path)) || (await download(admin, REPORTS, f.path));
    if (!bytes) throw new Error('Could not read the PDF ' + f.name);
    files.push({ name: f.name, bytes });
  }
  let mail;
  try { mail = await openMail(); }
  catch (e) { throw new Error('Could not load the mail sender: ' + String((e && e.message) || e).slice(0, 150)); }
  try { await mail.sendMail(runMail(step, gmailUser, files)); }
  finally { mail.close(); }
  await rpc('mp_sent', { p_run: step.run.run_id, p_part: step.part, p_parts: step.parts });
}

// The PDFs of reports over 14 days old. A problem here is only logged: it is tried again on the next run.
async function removeOldFiles(admin, rpc) {
  try {
    for (const old of (await rpc('mp_old_files')) || []) {
      const { error } = await admin.storage.from(REPORTS).remove(old.paths);
      if (error) throw new Error('Could not remove old PDFs: ' + error.message);
      await rpc('mp_files_removed', { p_run: old.run_id });
    }
  } catch (e) { console.error('progress-report-email:', e.message); }
}
