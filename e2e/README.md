# Sparkling Playground E2E Tests

End-to-end UI and JSB (Sparkling Method) test suite for `packages/playground` on both Android and iOS, driven by [Maestro](https://maestro.mobile.dev/) and executed automatically on GitHub Actions.

## Coverage

All flows live under `e2e/flows/playground/` and run against both the Android Debug APK (`com.tiktok.sparkling.playground`) and the iOS Simulator Debug app (`com.sparkling.playground`).

| Flow | Tags | JSB / Capability | Verified Behavior |
| --- | --- | --- | --- |
| `01-home-and-open-page.yaml` | `smoke`, `playground` | `router.open` | Loads home screen, opens `gp-screen.lynx.bundle`, asserts `GlobalProps — Screen & Safe Area` renders without load errors |
| `02-navigation-stack.yaml` | `smoke`, `playground` | `router.open`, `router.close` | Pushes Level 1 -> Level 2 in `Navigation Stack` and pops back to the home screen |
| `03-global-props.yaml` | `smoke`, `playground` | `GlobalProps` | Opens `Device & OS Info` and verifies platform (`android` / `ios`) and `osVersion` |
| `04-storage.yaml` | `smoke`, `playground` | `storage.setItem`, `storage.getItem` | Saves `key=tiktok, data=sparkling`, reads it back, and verifies the response payload |
| `05-settings-theme.yaml` | `smoke`, `playground` | `debugtool.getDevUrl`, Settings | Switches appearance (`Dark` / `Light` / `Auto`) and checks `System Info` and `Lynx SDK Version` |
| `06-jsb-router-params.yaml` | `jsb`, `router`, `playground` | `router.open` (`queryItems`), `router.close` | Navigates with custom params (`userId=42`, `action=view`), asserts `containerID` and forwarded params, then closes |
| `07-jsb-media-save-data-url.yaml` | `jsb`, `media`, `playground` | `media.saveDataURL` | Fills a sample 1x1 PNG base64 Data URL, saves it to disk, and verifies `Saved File`, `test-image.png`, and `filePath` |
| `08-jsb-media-download-file.yaml` | `jsb`, `media`, `playground` | `media.downloadFile` | Downloads a deterministic PNG from the local fixture server and verifies `filePath` (`.png`) and `httpCode: 200` |
| `09-jsb-suite.yaml` | `jsb`, `playground` | All methods below, plus `e2e.echo` / `e2e.emitEvent` | Opens the E2E-only `jsb-suite.lynx.bundle` page, which calls each method through the real pipe with success and error cases and prints one `[PASS|FAIL|INFO] <case> code=<n>` line per case; the flow asserts `JSB_SUITE_RESULT: PASS` |

### Built-in Method Status

- `sparkling-navigation`: `router.open` / `router.close` / `navigate` via UI flows; `router.open` missing `scheme` (-3) via the suite.
- `sparkling-storage`: `setItem` / `getItem` via UI flow; the suite adds `removeItem`, read-after-remove, missing `key` for all three (-3), and wrong-typed / null `key` (INFO only).
- `sparkling-media`: `saveDataURL` / `downloadFile` via UI flows; the suite adds `uploadFile` and `uploadImage` (multipart POST to the fixture server, using the file `saveDataURL` wrote) and missing required params (-3). `media.chooseMedia` is still not automated: every call opens the system photo picker / camera.
- Bridge-level (suite): calling an unregistered method returns -2; `e2e.echo` checks that a nested payload (string, int, float, bool, array, object) survives JS -> native -> JS; `e2e.emitEvent` checks that a native event reaches `pipe.on` with the sent token.

### JSB Suite

`packages/playground/src/lib/jsbSuite.ts` defines the cases and `packages/playground/src/pages/jsb-suite` runs them. Gating cases decide `JSB_SUITE_RESULT`; INFO cases record behaviour that is not specified yet (type coercion, `null` params) without failing the run. Expected codes are shared by both platforms: `1` success, `-2` unregistered method, `-3` invalid parameter.

`e2e.echo` and `e2e.emitEvent` are debug-only probe methods registered by the Playground app itself (Android: `app/src/debug/.../e2e/E2EProbeMethods.kt`; iOS: `SparklingGo/E2E/E2EProbeMethods.swift`, inside `#if DEBUG`). The suite page always uses fixture port `18923`. `src/lib/__tests__/jsbSuite.test.ts` checks the suite logic against an in-memory bridge.

## Layout

```text
.github/workflows/e2e.yml             # PR / push / manual CI workflow (Android + iOS)
e2e/
  README.md                           # This guide
  flows/playground/                   # Maestro YAML flows (01 through 08)
scripts/e2e/
  run-playground-android.sh           # Android build + emulator test runner
  run-playground-ios.sh               # iOS build + simulator test runner
  with-android-emulator.sh            # Headless Android emulator lifecycle helper for CI
  fixture-server.py                   # Local HTTP fixture server for media tests
```

## CI Auto-Trigger

`.github/workflows/e2e.yml` runs automatically on:

- Every `pull_request` whose diff touches any E2E-scoped path (`packages/playground/**`, `packages/sparkling-sdk/**`, `packages/sparkling-method/**`, `packages/methods/**`, `packages/sparkling-debug-tool/**`, `packages/sparkling-app-cli/**`, `packages/common/**`, `e2e/**`, `scripts/e2e/**`, `.github/workflows/e2e.yml`, `package.json`, `pnpm-lock.yaml`).
- Pushes to `main`.
- Manual `workflow_dispatch` with optional `platform` (`all` / `android` / `ios`) and `android_abi` (`x86_64` / `arm64-v8a`) inputs.

CI runs two jobs in parallel:

- **E2E Playground (Android)** on `ubuntu-latest`: builds the Playground Debug APK with `SPARKLING_USE_NATIVE_ASSETS=true`, boots an API 34 `x86_64` Pixel 6 emulator with KVM, runs all flows, and checks `logcat` for crashes or ANRs.
- **E2E Playground (iOS)** on `macos-latest`: restores cached CocoaPods, `generated/lynx-library`, and `DerivedData` (`ios-build-v2`), rebuilds `SparklingMacro` for the host architecture when needed, builds `SparklingGoInHouse` for `iphonesimulator`, boots an iPhone simulator, runs all flows, and checks `DiagnosticReports` for crash reports.

Both jobs upload `.e2e-artifacts/playground-{android,ios}/` as workflow artifacts (`e2e-playground-android` and `e2e-playground-ios`), including JUnit `report.xml`, per-flow assertion screenshots under `screenshots/`, full-run screen recordings under `recordings/`, Maestro debug logs, and native logs.

## Running Locally

### Prerequisites

- Node.js 22 or 24 and pnpm 10 (`pnpm install`)
- Python 3 (used by `scripts/e2e/fixture-server.py` and runner diagnostics)
- [Maestro CLI](https://maestro.mobile.dev/) (`curl -fsSL "https://get.maestro.mobile.dev" | bash`)
- **Android**: JDK 11 (for Gradle) and JDK 17 (for Maestro), Android SDK (`adb`), and a running emulator or connected device
- **iOS**: macOS with Xcode, Ruby 3.2+, CocoaPods, and at least one available iPhone Simulator runtime

### Run Full Suite

```bash
# Android (defaults to x86_64 ABI; use arm64-v8a for Apple Silicon emulators or physical devices)
SPARKLING_ABI_FILTERS=arm64-v8a bash scripts/e2e/run-playground-android.sh

# iOS (auto-selects a booted or compatible iPhone simulator)
bash scripts/e2e/run-playground-ios.sh
```

### Split Build and Test

Both scripts support `--build-only` and `--test-only` so you can iterate on Maestro flows without rebuilding native binaries:

```bash
# Build once
SPARKLING_ABI_FILTERS=arm64-v8a bash scripts/e2e/run-playground-android.sh --build-only
bash scripts/e2e/run-playground-ios.sh --build-only

# Re-run flows only
bash scripts/e2e/run-playground-android.sh --test-only
bash scripts/e2e/run-playground-ios.sh --test-only
```

### Run a Single Flow

Point `E2E_FLOW_DIR` to a single YAML file:

```bash
E2E_FLOW_DIR=e2e/flows/playground/07-jsb-media-save-data-url.yaml \
  bash scripts/e2e/run-playground-ios.sh --test-only
```

Or invoke Maestro directly once the app is installed (start `python3 scripts/e2e/fixture-server.py 127.0.0.1 18923` first if running `08-jsb-media-download-file.yaml`):

```bash
maestro --platform ios test \
  -e APP_ID=com.sparkling.playground \
  -e DOWNLOAD_TEST_URL=http://127.0.0.1:18923/sample.png \
  e2e/flows/playground/08-jsb-media-download-file.yaml
```

### Environment Variables

| Variable | Applies To | Default | Description |
| --- | --- | --- | --- |
| `E2E_FLOW_DIR` | Android, iOS | `e2e/flows/playground` | Directory or single YAML file passed to `maestro test` |
| `E2E_ARTIFACTS_DIR` | Android, iOS | `.e2e-artifacts/playground-{android,ios}` | Output directory for JUnit reports, screenshots, recordings, and logs |
| `E2E_RECORD_VIDEO` | Android, iOS | `1` | Record the full Maestro run into `recordings/*.mp4` (`0` to disable) |
| `E2E_FIXTURE_PORT` | Android, iOS | `18923` | Port for the local HTTP fixture server |
| `DOWNLOAD_TEST_URL` | Android, iOS | `http://10.0.2.2:18923/sample.png` (Android) / `http://127.0.0.1:18923/sample.png` (iOS) | Override target URL for `08-jsb-media-download-file.yaml` (the suite page always uses port `18923`) |
| `MAESTRO_BIN` | Android, iOS | `~/.maestro/bin/maestro` | Path to Maestro executable (falls back to `PATH`) |
| `SPARKLING_ABI_FILTERS` | Android | `x86_64` | Gradle ABI filter (`x86_64` for CI emulators, `arm64-v8a` for arm64 devices/emulators) |
| `ANDROID_SERIAL` | Android | First connected `adb` device | Target Android device serial |
| `SPARKLING_IOS_SIMULATOR` | iOS | Auto-selected | Preferred iOS simulator name or UDID |
| `SPARKLING_IOS_SCHEME` | iOS | `SparklingGoInHouse` | Xcode scheme to build |
| `IOS_DERIVED_DATA` | iOS | `packages/playground/ios/build` | Xcode DerivedData path |
| `SPARKLING_FORCE_POD_INSTALL` | iOS | `0` | Set to `1` to bypass cached `Pods` and force `pod install` |

## Adding a New JSB Flow

1. Create a numbered YAML file under `e2e/flows/playground/`, for example `09-jsb-<method>.yaml`.
2. Parameterize the bundle/application ID with `appId: ${APP_ID}` and start the flow with `- launchApp` so each flow is independent.
3. Add descriptive `tags` (for example `jsb`, the method package name, and `playground`).
4. Avoid external network dependencies. Use `scripts/e2e/fixture-server.py` (reachable at `10.0.2.2` on Android emulators and `127.0.0.1` on iOS simulators) for any HTTP download or upload verification.
5. Keep Playground UI automation-friendly:
   - Lynx debug builds expose accessibility nodes via `enableAccessibilityElement: true` (`packages/playground/lynx.shared.config.ts`) and debug-only Android hooks (`PlaygroundDebugHooksImpl.kt`). Release builds are unaffected.
   - Avoid `word-break: break-all` on text elements that E2E asserts on; Lynx Android inserts zero-width space (`\u200B`) characters between letters when `break-all` is enabled.
   - Use `height: 100%` (not `100vh`) inside `DemoPage` so content beneath the native navigation bar stays reachable inside `<scroll-view>`.

## Troubleshooting

When a run fails, both runner scripts re-run the first failed flow once to capture the exact failure screen and view hierarchy, then write everything under `.e2e-artifacts/playground-{android,ios}/`:

- `report.xml`: JUnit test report with per-flow pass/fail status and duration.
- `maestro-stdout.txt` and `maestro-debug/`: Maestro step output and debug traces.
- `screenshots/`: Per-flow key-state PNGs captured by Maestro `takeScreenshot` (`01-home-and-open-page.png` through `09-jsb-suite.png`).
- `recordings/`: Full-run simulator/emulator screen recording MP4(s) captured during `maestro test`.
- `initial-launch.png`, `failed-flow-screen.png`, `final-screen.png`: Runner-level screen captures.
- `failed-flow-window.xml` / `failed-flow-maestro-hierarchy.json` / `final-maestro-hierarchy.json`: Accessibility tree dumps for diagnosing selector mismatches.
- `logcat.txt` (Android) / `ios-app-log.txt` and `crash-reports/` (iOS): Native logs and crash reports.
- `fixture-server.log`: HTTP requests received by the local fixture server.
