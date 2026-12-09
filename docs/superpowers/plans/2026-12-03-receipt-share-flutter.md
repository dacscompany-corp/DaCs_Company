# DAC's Receipts in Flutter — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Kotlin receipt share app with one Flutter app that works on Android and the owner's iPhone, feeding the unchanged `share-capture.html` wizard.

**Architecture:** The app receives shared files (Android intents; iPhone Share Extension + App Group via `receive_sharing_intent`), filters them, converts HEIC to JPEG, then opens the wizard in an `InAppWebView` with an injected script that defines the same synchronous `window.DacsNative` the Kotlin app provides — only on our own origin. The iPhone build runs on a GitHub Actions macOS runner as an unsigned `.ipa`, sideloaded with Sideloadly.

**Tech Stack:** Flutter 3.38.9 (stable, matches this laptop), Dart; `receive_sharing_intent`, `flutter_inappwebview`, `flutter_image_compress`, `url_launcher`; GitHub Actions `macos-latest`; Node (tests only).

**Spec:** `docs/superpowers/specs/2026-12-03-receipt-share-flutter-design.md`

## Global Constraints

- Wizard URL: `https://dacs-company.vercel.app/share-capture.html?native=1`. Own origin = scheme `https`, host exactly `dacs-company.vercel.app`, port absent or 443. Never a prefix match.
- Bridge, synchronous: `fileCount()` → number; `fileAt(i)` → JSON string `{"name","type","data"}` (base64, no line breaks), `""` out of range; `manifest()` → JSON string `[{"name","type","size"}]`.
- Skip files that are empty or larger than **25 × 1024 × 1024** bytes.
- Accept `image/*` and `application/pdf`, single and multiple.
- Android: package `app.dacs.receiptshare`, **versionCode 3**, versionName `2.0.0`, signed with this laptop's debug key (so it installs over the Kotlin 1.x app).
- iPhone: bundle id `app.dacs.receiptshare`, extension `app.dacs.receiptshare.ShareExtension`, App Group `group.app.dacs.receiptshare`.
- Names: app name `DAC's Receipts`; share label `DAC's Admin — Receipt`.
- No upload, no Supabase, no project/expense knowledge in the app. `share-capture.html` is not edited.
- iPhone HEIC/HEIF → JPEG before hand-over; name keeps its stem, extension becomes `.jpg`, type `image/jpeg`.
- **No commits or pushes by the agent.** The owner commits and pushes by hand; every "commit" point below is "leave the files for the owner".
- `android-receipt-share/` stays untouched; retiring it is a separate approved step.
- Built files: `Documents\Receipts releases\dacs-receipts-<ver>-<code>.apk` / `.ipa`.

## Review Focus

1. **Second share while the app is open** — the wizard must reload with only the new files, not the old ones plus new (Task 4 test: `replacePending` replaces).
2. **Signed-in session lost between shares** — closing and re-sharing must not ask for login again (Task 7/8 device check, step "share twice").
3. **Unsupported or huge file shared** (a video, a 30 MB PDF) — the wizard still opens with zero files and "Pick the photo" works (Task 2 test `filterReceipts` drops them; device check).
4. **Several iPhone photos at once, all HEIC** — every one arrives as `.jpg` (Task 3 test + Task 8 device check with 3 photos).
5. **A link inside the wizard to another site** — opens in the phone's browser, and that page never gets `DacsNative` (Task 2 `isOwnOrigin` tests; Task 4 navigation rule).

---

### Task 0: iPhone share-menu spike (throwaway, gate)

Proves a free Apple ID + Sideloadly install can show a Flutter app with a Share Extension in the iPhone share menu. **If it fails, stop and report to the owner; do not start Task 1.**

**Files (all throwaway, on branch `spike/receipt-share-ios`):**
- Create: `receipt-share-spike/` (Flutter project)
- Create: `.github/workflows/receipt-share-spike.yml`

- [ ] **Step 1:** `flutter create --org app.dacs --project-name receipt_share_spike --platforms ios receipt-share-spike` (from repo root).
- [ ] **Step 2:** Add `receive_sharing_intent`; `lib/main.dart` shows `Got N files` from `ReceiveSharingIntent.instance.getInitialMedia()` and `getMediaStream()`.
- [ ] **Step 3:** Add the iOS Share Extension per the plugin's README, by hand-editing `ios/Runner.xcodeproj/project.pbxproj` (no Xcode on Windows): target `ShareExtension`, `ShareViewController: RSIShareViewController`, App Group `group.app.dacs.receiptshare` on both targets, `NSExtensionActivationSupportsImageWithMaxCount = 10`, `NSExtensionActivationSupportsFileWithMaxCount = 10`, URL scheme `ShareMedia-$(PRODUCT_BUNDLE_IDENTIFIER)` in Runner's Info.plist. Keep notes of every pbxproj edit — Task 5 reuses them.
- [ ] **Step 4:** Workflow, triggered on `push` to `spike/receipt-share-ios` and `workflow_dispatch`: `macos-latest`, `subosito/flutter-action` with `flutter-version: 3.38.9`, `flutter build ios --release --no-codesign` in `receipt-share-spike/`, then `mkdir Payload && cp -r build/ios/iphoneos/Runner.app Payload/ && zip -r receipt-share-spike.ipa Payload`, upload as artifact.
- [ ] **Step 5:** Owner pushes the branch. Expected: workflow green, artifact `receipt-share-spike.ipa` downloadable.
- [ ] **Step 6:** Owner: Developer Mode on; Sideloadly → USB → free Apple ID → install the `.ipa`; Settings → General → VPN & Device Management → trust the profile.
- [ ] **Step 7:** Owner shares 2 photos from Photos. **Pass = "DAC's…" / spike appears in the share menu and the app shows `Got 2 files`.** Record pass/fail and any Sideloadly error text in the spec's "Not verified yet".
- [ ] **Step 8 (pass):** Copy the working pbxproj/Info.plist/entitlements notes into Task 5. Owner deletes the spike branch. **(fail):** stop; bring options (e.g. paid account) to the owner.

---

### Task 1: Project scaffold

**Files:**
- Create: `receipt-share-app/` via `flutter create --org app.dacs --project-name receipt_share --platforms android,ios receipt-share-app`
- Modify: `.gitignore` (exceptions under the existing android-receipt-share block)
- Modify: `receipt-share-app/android/app/build.gradle(.kts)`, `android/app/src/main/AndroidManifest.xml`, `ios/Runner/Info.plist`, `pubspec.yaml`

- [ ] **Step 1:** Create the project. In `pubspec.yaml`: `version: 2.0.0+3`; add the four packages from Tech Stack (latest versions that resolve on Flutter 3.38.9).
- [ ] **Step 2:** Android: `applicationId "app.dacs.receiptshare"`, `minSdk 24`; release `signingConfig signingConfigs.debug`; `android:label="DAC's Receipts"`; `INTERNET` permission; `usesCleartextTraffic="false"`.
- [ ] **Step 3:** iOS: `CFBundleDisplayName` = `DAC's Receipts`, bundle id `app.dacs.receiptshare`, deployment target 14.0.
- [ ] **Step 4:** `.gitignore`: add `!receipt-share-app/` exceptions for `android/app/`, `android/gradle/`, `android/gradlew*`, plus ignores for `receipt-share-app/build/`, `.dart_tool/`, `android/local.properties`, `ios/Pods/`.
- [ ] **Step 5:** Verify: `git check-ignore -v receipt-share-app/android/app/build.gradle* receipt-share-app/lib/main.dart` prints nothing; `flutter analyze` in `receipt-share-app/` → `No issues found!`.

---

### Task 2: Bridge core (pure Dart)

**Files:**
- Create: `receipt-share-app/lib/bridge.dart`
- Test: `receipt-share-app/test/bridge_test.dart`

**Interfaces — Produces:**
- `class SharedReceipt { final String name; final String type; final Uint8List bytes; }`
- `const int kMaxBytes = 25 * 1024 * 1024;`
- `const String kWizardUrl = 'https://dacs-company.vercel.app/share-capture.html?native=1';`
- `bool isOwnOrigin(Uri uri)`
- `List<SharedReceipt> filterReceipts(List<SharedReceipt> files)` — drops empty, > kMaxBytes, and types not `image/*` or `application/pdf`
- `String buildBridgeScript(List<SharedReceipt> files)` — JS defining `window.DacsNative`

- [ ] **Step 1: Write failing tests**

```dart
test('own origin only', () {
  expect(isOwnOrigin(Uri.parse('https://dacs-company.vercel.app/share-capture.html')), isTrue);
  expect(isOwnOrigin(Uri.parse('https://dacs-company.vercel.app:443/x')), isTrue);
  expect(isOwnOrigin(Uri.parse('https://DACS-COMPANY.vercel.app/x')), isTrue);
  expect(isOwnOrigin(Uri.parse('http://dacs-company.vercel.app/x')), isFalse);
  expect(isOwnOrigin(Uri.parse('https://dacs-company.vercel.app.evil.com/x')), isFalse);
  expect(isOwnOrigin(Uri.parse('https://x.dacs-company.vercel.app/x')), isFalse);
  expect(isOwnOrigin(Uri.parse('https://dacs-company.vercel.app:8443/x')), isFalse);
});
test('filter drops empty, oversize, unsupported', () {
  final ok = SharedReceipt('a.jpg', 'image/jpeg', Uint8List(10));
  final out = filterReceipts([
    ok,
    SharedReceipt('e.jpg', 'image/jpeg', Uint8List(0)),
    SharedReceipt('big.pdf', 'application/pdf', Uint8List(kMaxBytes + 1)),
    SharedReceipt('v.mp4', 'video/mp4', Uint8List(10)),
  ]);
  expect(out.map((f) => f.name), ['a.jpg']);
});
test('bridge script matches the page contract', () async {
  final js = buildBridgeScript([SharedReceipt('r.pdf', 'application/pdf', Uint8List.fromList([1, 2, 3]))]);
  final r = await Process.run('node', ['-e', '''
    globalThis.window = {}; $js
    const d = window.DacsNative;
    console.log(JSON.stringify([d.fileCount(), JSON.parse(d.fileAt(0)), d.fileAt(1), d.fileAt(-1), JSON.parse(d.manifest())]));
  ''']);
  expect(jsonDecode(r.stdout), [1, {'name': 'r.pdf', 'type': 'application/pdf', 'data': 'AQID'}, '', '', [{'name': 'r.pdf', 'type': 'application/pdf', 'size': 3}]]);
});
test('names with quotes and script tags cannot break out', () async {
  final js = buildBridgeScript([SharedReceipt("a'\"</script> .jpg", 'image/jpeg', Uint8List(1))]);
  final r = await Process.run('node', ['-e', 'globalThis.window={}; $js console.log(JSON.parse(window.DacsNative.fileAt(0)).name)']);
  expect((r.stdout as String).trim(), "a'\"</script> .jpg");
});
```

- [ ] **Step 2:** `flutter test test/bridge_test.dart` → FAIL (undefined names).
- [ ] **Step 3:** Implement in `lib/bridge.dart`. Embed the data with `jsonEncode` (then escape `<`, ` `, ` `), and have `fileAt`/`manifest` return `JSON.stringify(...)` strings so the page's `JSON.parse` works unchanged. Base64 via `base64Encode`.
- [ ] **Step 4:** `flutter test test/bridge_test.dart` → all PASS.

---

### Task 3: HEIC → JPEG

**Files:**
- Create: `receipt-share-app/lib/heic.dart`
- Test: `receipt-share-app/test/heic_test.dart`

**Interfaces — Consumes:** `SharedReceipt` (Task 2). **Produces:**
- `bool isHeic(SharedReceipt f)` — type `image/heic`/`image/heif` or name ends `.heic`/`.heif` (any case)
- `String jpegName(String name)`
- `Future<SharedReceipt> toJpegIfHeic(SharedReceipt f)` — uses `FlutterImageCompress.compressWithList(format: CompressFormat.jpeg, quality: 90)`; non-HEIC returned unchanged; on conversion error returns the original (the wizard accepts HEIC).

- [ ] **Step 1: Failing tests**

```dart
expect(jpegName('IMG_1234.HEIC'), 'IMG_1234.jpg');
expect(jpegName('photo.heif'), 'photo.jpg');
expect(jpegName('noext'), 'noext.jpg');
expect(isHeic(SharedReceipt('a.HEIC', 'application/octet-stream', Uint8List(1))), isTrue);
expect(isHeic(SharedReceipt('a.jpg', 'image/heic', Uint8List(1))), isTrue);
expect(isHeic(SharedReceipt('a.jpg', 'image/jpeg', Uint8List(1))), isFalse);
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.

---

### Task 4: Receive + wizard screen

**Files:**
- Create: `receipt-share-app/lib/intake.dart`, `receipt-share-app/lib/wizard_page.dart`
- Modify: `receipt-share-app/lib/main.dart`, `android/app/src/main/AndroidManifest.xml`
- Test: `receipt-share-app/test/intake_test.dart`

**Interfaces — Consumes:** Tasks 2–3. **Produces:**
- `class Intake extends ChangeNotifier { List<SharedReceipt> get pending; Future<void> replacePending(List<SharedMediaFile> media); }` — reads each path, guesses type from `mimeType` or extension (`jpg/jpeg/png/webp/heic/heif/pdf`), runs `toJpegIfHeic`, then `filterReceipts`; **replaces** `pending`.
- `WizardPage` widget: `InAppWebView` at `kWizardUrl`, `initialUserScripts` = one `UserScript(source: buildBridgeScript(pending), injectionTime: AT_DOCUMENT_START, allowedOriginRules: {'https://dacs-company.vercel.app'})`; on `Intake` change → `removeAllUserScripts`, add the new one, `loadUrl(kWizardUrl)`.

- [ ] **Step 1: Failing test** — write two temp files, call `replacePending` twice; second call's names only; a `.mp4` path is dropped.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `Intake`, `WizardPage`, `main.dart` (wire `getInitialMedia()` then `reset()`, and `getMediaStream()`).
- [ ] **Step 4:** Navigation: `shouldOverrideUrlLoading` → `isOwnOrigin(url)` ? ALLOW : `launchUrl(url, mode: externalApplication)` + CANCEL. Android back: `canGoBack` ? goBack : `SystemNavigator.pop()`. WebView settings: `javaScriptEnabled`, `domStorageEnabled`, `thirdPartyCookiesEnabled: true`.
- [ ] **Step 5:** AndroidManifest: `launchMode="singleTask"`, activity `android:label="DAC's Admin — Receipt"`, intent filters SEND and SEND_MULTIPLE with `image/*` and `application/pdf` (copy from `android-receipt-share/app/src/main/AndroidManifest.xml`).
- [ ] **Step 6:** `flutter test` → all PASS; `flutter analyze` → no issues.

---

### Task 5: iPhone Share Extension (real app)

**Files:** `receipt-share-app/ios/ShareExtension/` (ShareViewController.swift, Info.plist, entitlements), `ios/Runner/Runner.entitlements`, `ios/Runner/Info.plist`, `ios/Runner.xcodeproj/project.pbxproj`

- [ ] **Step 1:** Repeat Task 0 Step 3 using its recorded edits, with the ids from Global Constraints. Extension display name `DAC's Admin — Receipt`; activation: images ≤ 10, files (PDF) ≤ 10.
- [ ] **Step 2:** `flutter analyze` still clean (the build itself is verified in Task 6).

---

### Task 6: iPhone build workflow

**Files:** Create `.github/workflows/receipt-share-ios.yml`

- [ ] **Step 1:** Triggers: `workflow_dispatch` and `push` with `paths: ['receipt-share-app/**', '.github/workflows/receipt-share-ios.yml']`. Job as Task 0 Step 4 but in `receipt-share-app/`; also `flutter test` before building. Artifact name `dacs-receipts-2.0.0-3.ipa`.
- [ ] **Step 2:** `.github/workflows/ci.yml` untouched; confirm with `git diff --stat .github/workflows/ci.yml` → empty.
- [ ] **Step 3:** Owner pushes. Expected: workflow green, artifact present. Save it to `Documents\Receipts releases\`.

---

### Task 7: Android build + device check

- [ ] **Step 1:** `flutter build apk --release` (JDK 21) → copy `build/app/outputs/flutter-apk/app-release.apk` to `Documents\Receipts releases\dacs-receipts-2.0.0-3.apk`.
- [ ] **Step 2:** Owner installs **over** the Kotlin app (no uninstall). Expected: installs as an update, still signed in.
- [ ] **Step 3:** Device checks, record each PASS/FAIL in the plan:
  - share 1 photo from Gallery → wizard shows it
  - share 3 photos → 3 arrive
  - share a PDF from Files → arrives
  - share a video → wizard opens, no files, "Pick the photo" works
  - share, close app, share again → no login prompt, only the new file
  - with the wizard open, share another photo → only the new one
  - tap a link to another site (if none, skip and note) → opens in Chrome
  - **Show details** reads `"native": true` with the right `nativeCount`

---

### Task 8: iPhone install + device check

- [ ] **Step 1:** Owner installs `dacs-receipts-2.0.0-3.ipa` with Sideloadly over USB (free Apple ID), trusts the profile.
- [ ] **Step 2:** Same checks as Task 7 Step 3, from Photos and Files, plus: share 3 HEIC photos → all arrive named `.jpg`; open one uploaded receipt in Chrome on the Windows laptop → it displays.
- [ ] **Step 3:** Note the install date; it expires 7 days later.

---

### Task 9: Docs

**Files:** Modify `docs/RECEIPT_SHARE_APP.md`, `docs/ARCHITECTURE.md` (module map mention), the spec's "Not verified yet".

- [ ] **Step 1:** RECEIPT_SHARE_APP.md: new top section for `receipt-share-app/` (Flutter): what it does, building Android (JDK 21) and iPhone (workflow + Sideloadly, weekly reinstall, Developer Mode), the bridge contract; mark `android-receipt-share/` as **superseded, kept until the owner approves removal**.
- [ ] **Step 2:** Spec: fill "Not verified yet" with the Task 0/7/8 results.
- [ ] **Step 3:** Leave everything uncommitted for the owner.
