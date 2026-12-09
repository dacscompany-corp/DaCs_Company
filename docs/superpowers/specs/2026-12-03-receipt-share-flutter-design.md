# DAC's Receipts in Flutter (Android + iPhone) — design

Date: 3 Dec 2026 · Status: **draft, awaiting owner approval**

## Intent

Rebuild the receipt share app (`android-receipt-share/`, Kotlin, "DAC's Receipts" /
share label "DAC's Admin — Receipt") as **one Flutter (Dart) app** so it also runs on the
owner's **personal iPhone**. The job does not change: appear in the phone's share menu,
take a receipt photo or PDF, and open the existing `share-capture.html` wizard with the
file already in it.

Why: one codebase for both phones, and receipts can be shared straight from the iPhone's
Photos share menu instead of using "Pick the photo" in Safari.

## Goals

- Same behaviour as today on Android, from Flutter code.
- Works on the owner's own iPhone, installed for free.
- `share-capture.html` and the rest of the website **unchanged**.

## Non-goals

- No App Store, no TestFlight, no $99 Apple Developer account (for now: one personal
  iPhone only).
- No office-staff iPhones.
- No change to the wizard, expenses, Supabase or the money model.
- Not part of WorkMate (decided 3 Dec: different users; crew must never see receipts).

## Anti-goals (failure even if it "works")

- The app uploads anything, or knows about projects, expense types or Supabase.
- Any page other than our own site can read the shared files.
- Breaking the working Android app before the Flutter one is proven on a real Android phone.
- iPhone receipts stored as HEIC that the office can't open in Chrome on Windows.

## Constraints

- **iPhone build needs macOS.** The owner has only a Windows laptop, so the iPhone build
  runs on a **cloud Mac: GitHub Actions** (`macos` runner; free because the repository is
  public). Output: an **unsigned `.ipa`**.
- **iPhone install:** free Apple ID + **Sideloadly on Windows over USB**. The app expires
  after **7 days**; reinstall weekly. iPhone needs **Developer Mode** on (one time).
  Free accounts: max 3 sideloaded apps, max 10 App IDs per 7 days (the app + its share
  extension use 2).
- **iPhone share menu needs a Share Extension** (a small Swift target) and usually an
  **App Group** to pass the file to the app. **Unknown: whether this works on a free
  account through Sideloadly.** → proven by the spike below before any real work.
- Android build: JDK 21 (see `docs/RECEIPT_SHARE_APP.md`).
- Repo `.gitignore` blanket-ignores `app/`, `gradle/`, `gradlew`. A Flutter project has
  `android/app/` and `android/gradle/`, so it needs explicit `!` exceptions like
  `android-receipt-share/` has (check with `git check-ignore`).
- The owner commits and pushes by hand. The GitHub Actions workflow only runs after they
  push it.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | One Flutter app for Android + iPhone, replacing the Kotlin app; spike first | One codebase; iPhone share menu on a free account unproven until the spike |
| B | Keep Kotlin for Android, Flutter for iPhone only | Doesn't touch working Android, but two apps to maintain |
| C | No iPhone app; Safari's "Pick the photo" | Free and works today; no share-menu sharing |

Owner picked **A** on 3 Dec 2026.

## The contract with the website (must stay exactly this)

`share-capture.html` (`scHasNativeBridge` / `scLoadNativeFiles`, ~line 240) expects a
**synchronous** `window.DacsNative` object:

- `fileCount()` → number
- `fileAt(i)` → JSON string `{ "name", "type", "data" }`, `data` = base64 (no line breaks);
  `""` when out of range
- `manifest()` → JSON string `[{ name, type, size }]` (diagnostics)

The page reads it **after sign-in** (inside `onAuthStateChanged`), so the object only has
to exist before the page finishes loading. URL: `https://dacs-company.vercel.app/share-capture.html?native=1`.

Flutter's WebView message channels are asynchronous, so the app does not use them for this.
Instead it **injects a script** into the page that defines `window.DacsNative` with the
files already inside it (my call: `flutter_inappwebview` user script). Same page code, no
web change.

## Design

1. **Receive** — Android: share intents for `image/*` and `application/pdf`, single and
   multiple, as today. iPhone: Share Extension accepting images and PDFs, handing the files
   to the app. (My call: the `receive_sharing_intent` plugin, or whatever the spike proves
   works on a free account.)
2. **Prepare** — read each file; skip empty or > 25 MB (same limit as the page). **On
   iPhone, convert HEIC/HEIF photos to JPEG** before handing over (my call, for the
   anti-goal above). Keep the original name, changing the extension to `.jpg` when converted.
3. **Hand over** — open the wizard URL in an in-app WebView and inject `DacsNative`.
4. **Lock to our site** — inject the bridge **only on `https://dacs-company.vercel.app`**
   (exact scheme + host + port 443, never a prefix match; same rule as the 2026-09-27 fix
   in `ShareActivity.kt`). Any other link opens in the phone's browser, outside the app.
5. **Stay signed in** — the WebView keeps its cookies and local storage between shares.
6. **Share again while open** — replace the pending files and reload the wizard.
7. **Opened without a share** — just open the wizard (the "Pick the photo" button works).
8. **Names** — app name "DAC's Receipts", share label "DAC's Admin — Receipt" (unchanged).

## Order of work

1. **Spike (throwaway):** a bare Flutter app with an iPhone Share Extension that only shows
   "Got N files". GitHub Actions builds the unsigned `.ipa`; owner installs it with Sideloadly
   over USB and shares a photo from Photos. **Pass = the app is in the share menu and shows
   the right count.** Fail → stop and come back with options (e.g. the $99 account) before
   writing the real app.
2. Real app in a new folder `receipt-share-app/` (Flutter), Android first, tested on the
   owner's Android phone against the live wizard.
3. iPhone build + install on the owner's iPhone, same tests.
4. Android: same package id `app.dacs.receiptshare`, **versionCode 3**, signed with the
   same debug key on this laptop so it installs over the old app. Only after that works:
   retire `android-receipt-share/` (separate approved step) and update
   `docs/RECEIPT_SHARE_APP.md` + the `.gitignore` exceptions.

Built files go to a new `Documents\Receipts releases\` folder as
`dacs-receipts-<ver>-<code>.apk` / `.ipa`, like WorkMate's releases folder (my call).

## Left to the builder

- Exact plugin versions; Flutter project layout.
- GitHub Actions workflow details (manual trigger only, `workflow_dispatch`, so it never
  runs on ordinary pushes or slows CI).
- How the injected script carries large files (inline base64 is fine up to the 25 MB limit).

## Not verified yet

- Free-account share extension on iPhone (the spike).
- Whether the owner's GitHub account can see Actions artifacts for this repository.
