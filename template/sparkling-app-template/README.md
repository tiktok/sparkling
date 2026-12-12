# sparkling-app-template

This template supports both local-bundle and remote-bundle workflows in development.

## Dev Server Port

Configure the preferred port in `app.config.ts`:

```ts
export default {
  dev: {
    server: {
      port: 5969,
    },
  },
}
```

`sparkling dev --port <number>` will update `dev.server.port` automatically.

## Debug Bundle Source (Local or Remote)

In **Debug** builds, the dev URL input supports two forms:

- Remote URL: `http://127.0.0.1:5969/main.lynx.bundle`
- Local bundle: `main.lynx.bundle`

Behavior:

- The default Debug source is the packaged local bundle: `main.lynx.bundle`
- `http(s)://...` -> app loads with `url=...`
- `*.lynx.bundle` (or other non-http value) -> app loads with `bundle=...`

## HarmonyOS

HarmonyOS is generated only when selected during project creation:

```sh
npm create sparkling-app@latest my-app -- --platforms android,ios,harmony
```

The default platforms, including with `--yes`, are Android and iOS. Install
DevEco Studio with a **build SDK API 26 or later** and set `DEVECO_SDK_HOME` to
the installation's `sdk` directory. The **minimum device API is 22**. From the
app root, install the JavaScript dependencies and run:

```sh
pnpm build:harmony
```

This compiles the Lynx entries from `app.config.ts`, copies the bundles and images into the HAP, installs OHPM dependencies, and builds the default product. The HAP is under `harmony/entry/build/default/outputs/default/`. The app compiles against and targets SDK 26.0.0. Its minimum supported system is HarmonyOS 6.0.2 (API 22).

The `entry` module uses the versioned OHPM package `@sparkling/runtime`.
To receive runtime fixes, update its version in `harmony/entry/oh-package.json5`,
run `ohpm install --all` from `harmony/`, and rebuild. Reusable runtime source is
not copied into generated projects.

`sparkling doctor` and `--platform all` skip HarmonyOS when no host is present.
In a HarmonyOS project, SDK problems are warnings unless `--platform harmony`
is requested explicitly, in which case a failed SDK check exits with code 1.

To run on a device, open `harmony/` in DevEco Studio and configure signing for the default product with the generated app's bundle name. Connect a device running API 22 or later and run `pnpm run:harmony`. With multiple devices, use `pnpm run:harmony --device <hdc-target>`.

The ArkTS host loads packaged Lynx pages, resolves `asset:///` images and exposes container IDs, route query parameters and viewport insets. Its method bridge implements `router.open`, `router.close`, `storage.getItem`, `storage.setItem` and `storage.removeItem`. Pass a `MethodRegistry` to `SparklingPage` to register additional ArkTS handlers. The media package, method autolinking and dev-server hot reload currently have Android/iOS implementations only.

The template registers the home page and subsequent pages in the same navigation stack. Page changes and app foreground/background transitions send `viewAppeared` and `viewDisappeared`, their iOS aliases `kHybridKitEventViewDidAppear` and `kHybridKitEventViewDidDisappear`, and `viewDisappearedWithType` with a `type` of `covered`, `destroy` or `appResignActive`.

## Android Host Selection During `run:android`

`sparkling run:android` automatically picks host behavior:

- Emulator: uses `127.0.0.1` and applies `adb reverse tcp:<port> tcp:<port>`
- Physical device: injects your local LAN IPv4

## Optional sparkling method packages

The template ships with **`sparkling-navigation` only** (router) in npm, native autolink, Gradle, and CocoaPods.

Other method packages like `sparkling-media` (image picker, camera) and `sparkling-storage` (key-value persistence) are **not included by default**. Add them when your app needs those capabilities:

### 1. Install the npm package

```bash
pnpm add sparkling-media
# or
pnpm add sparkling-storage
```

### 2. Run autolink

```bash
pnpm autolink
# or: sparkling autolink
```

This single command updates all native integration points:

| Platform | Files updated |
|----------|---------------|
| Android  | Sparkling method Gradle links; `SparklingAutolink.kt` method registry |
| iOS      | Sparkling method pod links; `SparklingAutolink.swift` method registry |

### 3. Reinstall pods (iOS only)

```bash
cd ios && pod install && cd ..
```

### 4. Rebuild native apps

```bash
pnpm run:android   # or run:ios
```

Now you can import and use the newly added methods in your Lynx code:

```ts
import { pickImage } from 'sparkling-media'
import { setItem, getItem } from 'sparkling-storage'
```

## Lynx libraries

The native host also enables the Lynx library Autolink plugins. A non-method Lynx library that ships `lynx.lib.json` can be installed as an npm dependency and linked by the Lynx Android Gradle and iOS CocoaPods plugins. Sparkling method packages continue to use `sparkling autolink` and `module.config.json`.

## Release Behavior

Release builds do not rely on debug-tool configuration.

- iOS Release: loads from `bundle=...` only
- Android Release: loads from `bundle=...` only

That means release packages read Lynx bundles from app assets/resources, not remote dev URLs.
