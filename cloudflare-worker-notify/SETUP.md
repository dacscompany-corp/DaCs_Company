# Nightly Project-Management Push — Setup

Daily at **11:59 PM Philippine time**, the admin gets a notification for a chosen
project: **Remaining cash receipt · Progress · Direct cost · Today's expenses ·
Revolving-fund running balance** — even when the app is closed.

Pieces: a service worker + bell toggle (already in the app) → `push_subscriptions`
table → this Cloudflare cron worker that computes the numbers and sends the push.

## 1. Generate VAPID keys (one keypair, once)
```bash
npx web-push generate-vapid-keys
```
Copy the **Public Key** and **Private Key** it prints.

## 2. Put the PUBLIC key in the app
Edit `js/push-notify.js`:
```js
const PM_VAPID_PUBLIC_KEY = 'PASTE_THE_PUBLIC_KEY_HERE';
```

## 3. Create the database table
In Supabase → SQL Editor, run the contents of
`supabase/migrations/0011_push_subscriptions.sql` (same as the revolving-fund step).

## 4. Configure & deploy the worker
```bash
cd cloudflare-worker-notify
# edit wrangler.toml → set SUPABASE_URL to your project URL
npx wrangler secret put SUPABASE_SERVICE_ROLE   # Supabase → Settings → API → service_role key
npx wrangler secret put VAPID_PUBLIC            # the public key from step 1
npx wrangler secret put VAPID_PRIVATE           # the private key from step 1
npx wrangler secret put VAPID_SUBJECT           # e.g. mailto:you@yourdomain.com
npx wrangler secret put TRIGGER_KEY             # any random string (for testing)
npx wrangler deploy
```
The cron is already set to `59 15 * * *` (15:59 UTC = 11:59 PM PHT).

## 5. Turn it on (per device)
Open the admin app on the phone/computer that should receive it → open a project →
**Project Management workspace** → tap **🔔 Notify me daily** in the top bar → Allow.
Repeat on each device/project you want.

## 6. Test without waiting for midnight
```
https://dacs-notify.<your-subdomain>.workers.dev/run?key=YOUR_TRIGGER_KEY
```
A notification should arrive within a few seconds on any subscribed device.

## Notes
- **HTTPS required.** Web Push only works on `https://` (your Vercel URL) — not on
  `http://127.0.0.1:5501`. Test the bell/permission on the deployed site.
- The service-role key bypasses RLS so the worker can read every project's numbers;
  keep it a **secret** (never in client code).
- Dead subscriptions (uninstalled/expired) are auto-removed when the push returns 404/410.
- Timezone: change the cron in `wrangler.toml` if you ever need a different time
  (Cloudflare crons are UTC; PHT = UTC+8).

## Site report pushes (0130)
Two more crons run the Site Daily Report pushes (the service worker and bell are in the app):
- `30 8 * * *` = **4:30 PM Manila** reminder to supervisors who have not sent today's report.
- `0 10 * * *` = **6:00 PM Manila** summary to owner accounts.

The server sends nothing on Sundays. Test one job by hand (add `&debug=1` to see who was sent to):
```
https://dacs-notify.<your-subdomain>.workers.dev/run?key=YOUR_TRIGGER_KEY&job=reminder&debug=1
https://dacs-notify.<your-subdomain>.workers.dev/run?key=YOUR_TRIGGER_KEY&job=summary&debug=1
```
**`wrangler.toml` is git-ignored**, so the cron list lives only on the machine that deploys. A new
machine must re-add **all four** crons (`59 15 * * *`, `30 8 * * *`, `0 10 * * *`, `*/5 * * * *`) before
`npx wrangler deploy`, or the missing ones silently stop.

## Site report emails (0131, 0132)
A fourth cron, `*/5 * * * *` (**every 5 minutes**), wakes the `sr-report-email` Edge Function. It
turns each new Site Daily Report send or edit into a formal PDF and emails it, **through Gmail**
(dacsapplication@gmail.com, to itself, every chosen address in Bcc), to the addresses the main owner
sets on Daily Reports › Supervisors › "Email copy of every report" (up to 5; never saved =
dacsapplication@gmail.com; empty = paused). The function keeps its own queue (`sr_report_emails`), so
a failed email is tried again later and nothing is lost. Reports sent before 0131 are not emailed.

One-time setup (each step needs the owner's go-ahead):
1. On **dacsapplication@gmail.com**, turn on **2-Step Verification**, then make an **app password**
   (Google Account › Security › App passwords). Google shows 16 letters in groups; spaces don't matter.
2. In **Supabase › Edge Functions › Secrets**, add `GMAIL_APP_PASSWORD` (those 16 letters) and
   `REPORT_EMAIL_KEY` (a long random string, e.g. PowerShell:
   `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')`). Optional: `GMAIL_USER`
   (default dacsapplication@gmail.com).
3. Sign in to Cloudflare as dacsapplication@ (`npx wrangler login` in this folder) and give the
   worker the **same** key: `npx wrangler secret put REPORT_EMAIL_KEY`.
4. Apply migrations `0131` and `0132`, then deploy the function **without** the sign-in check (the
   shared key protects it): `npx supabase functions deploy sr-report-email --no-verify-jwt`.
5. Add `*/5 * * * *` to `wrangler.toml` (done on the developer's machine) and `npx wrangler deploy`.
   The free plan allows 5 cron triggers per account; this worker then uses 4.
6. Type the addresses on the card and press Save. Its status line says "Gmail not set up yet",
   "Not sent yet", "Last sent: …" or "Problem: …".

Test by hand: `/run?key=YOUR_TRIGGER_KEY&job=email&debug=1` answers with how many were claimed, sent and
failed. While `GMAIL_APP_PASSWORD` is unset the function takes nothing, so reports wait in the queue.

## Phone and office alerts (0147, 0148)
The same `*/5 * * * *` cron also wakes the `wm-alerts` Edge Function (WorkMate phones, through Firebase) and
then sends the office's own alerts (new request, problem on site) as web pushes. No new cron, no new
worker secret: it uses `REPORT_EMAIL_KEY` and the VAPID keys already here. One failing never stops the
report emails, and the other way round.

One-time setup (each step needs the owner's go-ahead):
1. Apply migration `0147`, then deploy the function **without** the sign-in check (the shared key protects it):
   `npx supabase functions deploy wm-alerts --no-verify-jwt`.
2. `npx wrangler deploy` in this folder. Office alerts work from here on.
3. For the phones: make the Firebase project, then Firebase › Project settings › Service accounts ›
   Generate new private key. Paste the whole JSON file into **Supabase › Edge Functions › Secrets** as
   `FIREBASE_SERVICE_ACCOUNT`, then delete the file. It never goes into chat, the app or git.

Test by hand: `/run?key=YOUR_TRIGGER_KEY&job=alerts&debug=1`. While `FIREBASE_SERVICE_ACCOUNT` is unset the
answer says so, nothing is sent to phones and the alerts wait (up to 24 hours).

**Site needs (0148):** the same step also sends the office's answers to the site supervisors, on the phones
where "Alerts on this phone" is on. No new cron, secret or function. Apply `0148` first, then
`npx wrangler deploy` in this folder. Until `0148` is there, the `supervisors` part of the answer above is an
error and the rest runs as before.

## Morning progress report (0149)
The same `*/5 * * * *` cron also calls the `progress-report-email` Edge Function. From 7:00 AM Manila, Monday to
Saturday, it makes one PDF per site from the workers' Time Outs and sends one Gmail to the addresses on
**Attendance › Weekly reports › Morning progress report** (off until the main owner turns it on there). One call does
one step, so the worker calls it again while there is more, 6 times at most in one run. No new cron, no new secret: it
uses `REPORT_EMAIL_KEY` and the `GMAIL_APP_PASSWORD` already set for the site report emails.

One-time setup (each step needs the owner's go-ahead):
1. Apply migration `0149`.
2. Deploy the function **without** the sign-in check (the shared key protects it):
   `npx supabase functions deploy progress-report-email --no-verify-jwt`.
3. `npx wrangler deploy` in this folder. Until step 1 and 2 are done, this part only logs an error and the rest runs as before.

Test by hand: `/run?key=YOUR_TRIGGER_KEY&job=progress&debug=1` answers with the steps it took, for example
`["site","site","email","nothing"]`, or `["nothing"]` when there is nothing to do.
