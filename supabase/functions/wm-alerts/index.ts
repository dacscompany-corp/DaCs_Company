// ═══════════════════════════════════════
// Edge Function: wm-alerts (0147)
//
// Phone alerts for WorkMate. The dacs-notify worker calls it every 5 minutes.
// Each run:
//   1. al_collect()  queues an alert for each new task, request, problem …
//                    (for the phones AND for the office's browsers)
//   2. al_claim()    takes up to 20 that are due, checked again
//   3. sends them to the phones through Firebase, then al_done / al_failed.
// Office alerts are sent by the worker itself, after this answers.
//
// The Time In / Time Out reminders do not pass here: the phone makes them.
//
// Caller: POST with "Authorization: Bearer <REPORT_EMAIL_KEY>", the key the
// worker already shares with sr-report-email. Deployed with --no-verify-jwt
// because that key is a shared secret, not a sign-in.
//
// Secrets (Supabase › Edge Functions › Secrets):
//   REPORT_EMAIL_KEY           already set (0131)
//   FIREBASE_SERVICE_ACCOUNT   the whole JSON file from Firebase › Project
//                              settings › Service accounts. While unset
//                              nothing is taken or sent, and nothing counts
//                              as a try. Never logged, never in an answer.
//
// Outside the money model: no amounts anywhere.
// Deploy: supabase functions deploy wm-alerts --no-verify-jwt
//         (both files: index.ts, fcm.mjs)
// ═══════════════════════════════════════
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { readAccount, sendDue } from "./fcm.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RUN_KEY = Deno.env.get("REPORT_EMAIL_KEY") || "";
const ACCOUNT_JSON = Deno.env.get("FIREBASE_SERVICE_ACCOUNT") || "";

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function sameKey(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "BAD_REQUEST" }, 405);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!sameKey(bearer, RUN_KEY)) return json({ error: "AUTH_REQUIRED" }, 401);
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new Error(name + ": " + error.message);
    return data;
  };

  try {
    const collected = await rpc("al_collect");
    if (!ACCOUNT_JSON.trim()) return json({ ok: true, collected, skipped: "FIREBASE_SERVICE_ACCOUNT not set" });
    const out = await sendDue({ account: readAccount(ACCOUNT_JSON), rpc, fetch, now: () => Date.now() });
    return json({ ok: true, collected, ...out });
  } catch (e) {
    console.error("wm-alerts failed:", (e as Error)?.message || "unknown");
    return json({ error: "SERVER_ERROR" }, 500);
  }
});
