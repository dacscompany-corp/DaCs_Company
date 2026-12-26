// ═══════════════════════════════════════
// Edge Function: progress-report-email (0149)
//
// The Morning Progress Report: at 7:00 AM Manila, Monday to Saturday, one Gmail
// with each site's work from the workers' Time Outs, and one photo PDF per site.
// The dacs-notify worker calls this every 5 minutes, a few times in a row while
// there is more to do. ONE CALL DOES ONE STEP, because a function gets 2 seconds
// of CPU: open today's report when it is time (mp_open), then take the next step
// (mp_claim): one site's PDF, kept in the private bucket mp-reports, or one
// email. A failed step is taken again later by the database's own timing.
// With nothing to do it removes PDFs over 14 days old.
//
// Gmail has no "send once" key: a crash in the moment after Gmail accepts an
// email but before it is marked sent could send it twice (never zero), as in
// sr-report-email. One Message-ID per report and part.
//
// Caller: POST with "Authorization: Bearer <REPORT_EMAIL_KEY>". Deployed with
// --no-verify-jwt because that key is a shared secret, not a sign-in.
// Answer: { ok, did: "site" | "email" | "nothing" | "skipped", more, failed? }
//
// Secrets: the ones sr-report-email already uses (REPORT_EMAIL_KEY,
// GMAIL_APP_PASSWORD, optional GMAIL_USER). Nothing new.
//
// Outside the money model: names, sites, notes and photos only.
// Deploy: supabase functions deploy progress-report-email --no-verify-jwt
//         (index.ts, step.mjs, doc.mjs, and ../sr-report-email/doc.mjs and letterhead.mjs)
// ═══════════════════════════════════════
import * as PDFLib from "https://esm.sh/pdf-lib@1.17.1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { LETTERHEAD_JPG_B64 } from "../sr-report-email/letterhead.mjs";
import { renderSitePdf } from "./doc.mjs";
import { oneStep } from "./step.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RUN_KEY = Deno.env.get("REPORT_EMAIL_KEY") || "";
const GMAIL_USER = Deno.env.get("GMAIL_USER") || "dacsapplication@gmail.com";
const GMAIL_PASS = (Deno.env.get("GMAIL_APP_PASSWORD") || "").replace(/\s+/g, "");

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Loaded only when there is an email to send. Timeouts: a blocked or slow Gmail
// fails within seconds instead of holding the call until the platform stops it.
async function openMail() {
  const nodemailer = (await import("npm:nodemailer@10.6.4")).default;
  return nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: GMAIL_USER, pass: GMAIL_PASS },
    connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000,
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "BAD_REQUEST" }, 405);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!sameKey(bearer, RUN_KEY)) return json({ error: "AUTH_REQUIRED" }, 401);
  // No app password yet: nothing is opened or taken, so no report is lost. The card says "Gmail not set up yet".
  if (!GMAIL_PASS) return json({ ok: true, did: "skipped", more: false });

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
    const result = await oneStep({
      admin, openMail, gmailUser: GMAIL_USER,
      // deno-lint-ignore no-explicit-any
      drawSite: (run: any, site: any, photos: Map<string, Uint8Array | null>) =>
        renderSitePdf(run, site, PDFLib, { letterhead: Uint8Array.from(atob(LETTERHEAD_JPG_B64), (c) => c.charCodeAt(0)), photos }),
    });
    return json({ ok: true, ...result });
  } catch (e) {
    console.error("progress-report-email failed:", e);
    return json({ error: "SERVER_ERROR" }, 500);
  }
});
