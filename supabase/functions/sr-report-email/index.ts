// ═══════════════════════════════════════
// Edge Function: sr-report-email (0131, 0132)
//
// Turns each Site Daily Report send / edit into a formal PDF and emails it to
// the addresses the main owner chose on Daily Reports › Supervisors (0132;
// never saved = dacsapplication@gmail.com). Gmail sends it: from the company
// inbox to itself, every chosen address in Bcc. The dacs-notify worker calls
// it every 5 minutes; it takes up to 3 queued report versions
// (sr_email_claim), emails each, then marks it done (sr_email_done) or failed
// (sr_email_failed). A failed one is taken again later by the queue's own
// timing, so nothing is lost. Gmail has no "send once" key: a crash in the
// moment after Gmail accepts a message but before it is marked sent could send
// that version twice on the retry (never zero). One Message-ID per version.
// Every run tells the database whether the Gmail app password is set
// (sr_email_seen), so the office card can say "Gmail not set up yet".
//
// Caller: POST with "Authorization: Bearer <REPORT_EMAIL_KEY>". Deployed with
// --no-verify-jwt because that key is a shared secret, not a sign-in.
//   {}                     → email what is queued
//   { "preview_event": N } → return version N's PDF, send and mark nothing
//
// Secrets (Supabase › Edge Functions › Secrets):
//   REPORT_EMAIL_KEY    shared with the dacs-notify worker (required)
//   GMAIL_APP_PASSWORD  the Gmail app password (16 letters; spaces are
//                       removed); while unset nothing is taken or sent
//   GMAIL_USER          optional; default dacsapplication@gmail.com
//
// Outside the money model: names, sites, words and photos only.
// Deploy: supabase functions deploy sr-report-email --no-verify-jwt
//         (all three files: index.ts, doc.mjs, letterhead.mjs)
// ═══════════════════════════════════════
import * as PDFLib from "https://esm.sh/pdf-lib@1.17.1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildModel, fileNameOf, mailError, mailOptionsOf, renderPdf } from "./doc.mjs";
import { LETTERHEAD_JPG_B64 } from "./letterhead.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RUN_KEY = Deno.env.get("REPORT_EMAIL_KEY") || "";
const GMAIL_USER = Deno.env.get("GMAIL_USER") || "dacsapplication@gmail.com";
const GMAIL_PASS = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");
const PER_RUN = 3;

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const LETTERHEAD = Uint8Array.from(atob(LETTERHEAD_JPG_B64), (c) => c.charCodeAt(0));

// deno-lint-ignore no-explicit-any
async function pdfFor(admin: any, item: any) {
  const model = buildModel(item);
  const photos = await Promise.all(model.photos.map(async (p: string) => {
    try {
      const { data, error } = await admin.storage.from("uploads").download(p);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    } catch (_e) { return null; }
  }));
  const bytes = await renderPdf(model, PDFLib, { letterhead: LETTERHEAD, photos });
  return { model, bytes: bytes as Uint8Array };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "BAD_REQUEST" }, 405);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!sameKey(bearer, RUN_KEY)) return json({ error: "AUTH_REQUIRED" }, 401);
  const body = await req.json().catch(() => ({}));
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  try {
    // A look at one version's PDF, for checking the layout. Sends and marks nothing.
    if (body && body.preview_event != null) {
      const { data: item, error } = await admin.rpc("sr_email_item", { p_event: Number(body.preview_event) });
      if (error) return json({ error: "SERVER_ERROR", detail: error.message }, 500);
      if (!item) return json({ error: "NOT_FOUND" }, 404);
      const { model, bytes } = await pdfFor(admin, item);
      return new Response(bytes, {
        headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="' + fileNameOf(model) + '"' },
      });
    }

    // No app password yet: leave the queue alone, so everything waits and nothing is counted as a try.
    if (!GMAIL_PASS) {
      await admin.rpc("sr_email_seen", { p_ready: false });
      return json({ ok: true, skipped: "GMAIL_APP_PASSWORD not set", sent: 0, failed: 0 });
    }
    await admin.rpc("sr_email_seen", { p_ready: true });

    const { data: items, error } = await admin.rpc("sr_email_claim", { p_limit: PER_RUN });
    if (error) return json({ error: "SERVER_ERROR", detail: error.message }, 500);
    let sent = 0, failed = 0;
    if ((items || []).length) {
      // The mail sender loads here, after the run marker and only when there is
      // something to send: if it cannot load, the taken reports are marked
      // failed (the card shows Problem, and the queue tries them again later)
      // instead of the run stopping where nobody can see why.
      // deno-lint-ignore no-explicit-any
      let nodemailer: any;
      try {
        nodemailer = (await import("npm:nodemailer@10.6.4")).default;
      } catch (e) {
        const why = "Could not load the mail sender: " + String((e as Error)?.message || e).slice(0, 150);
        for (const item of items) await admin.rpc("sr_email_failed", { p_event: Number(item.event_id), p_error: why });
        console.error("sr-report-email:", why);
        return json({ error: "MAILER_LOAD_FAILED", claimed: items.length, sent: 0, failed: items.length }, 500);
      }
      // Timeouts: a blocked or slow Gmail fails within seconds instead of
      // holding the run until the platform stops it.
      const transport = nodemailer.createTransport({
        host: "smtp.gmail.com", port: 465, secure: true,
        auth: { user: GMAIL_USER, pass: GMAIL_PASS },
        connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000,
      });
      try {
        for (const item of items) {
          const id = Number(item.event_id);
          try {
            const { model, bytes } = await pdfFor(admin, item);
            const info = await transport.sendMail(mailOptionsOf(model, item.to || [], GMAIL_USER, bytes));
            await admin.rpc("sr_email_done", { p_event: id, p_provider_id: String(info.messageId || "") });
            sent++;
          } catch (e) {
            await admin.rpc("sr_email_failed", { p_event: id, p_error: mailError(e) });
            failed++;
          }
        }
      } finally { transport.close(); }
    }
    return json({ ok: true, claimed: (items || []).length, sent, failed });
  } catch (e) {
    console.error("sr-report-email failed:", e);
    return json({ error: "SERVER_ERROR" }, 500);
  }
});
