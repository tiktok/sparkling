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

This compiles the Lynx entries from `app.config.ts`, copies the bundles and images into the HAP, installs OHPM dependencies, and builds the default product. The HAP is under `harmony/entry/build/default/outputs/default/`. The app compiles with the installed SDK and targets SDK 26.0.0. Its minimum supported system is HarmonyOS 6.0.2 (API 22).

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
