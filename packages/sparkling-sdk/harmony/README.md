# Sparkling HarmonyOS runtime

The `runtime/` HAR module owns the reusable ArkTS host, routing, method bridge,
storage and lifecycle code. Apps contain their own `entry` host and depend on a
version of `@sparkling/runtime` from OHPM. Runtime fixes are delivered through a
dependency upgrade rather than by copying replacement source into every app.

- Minimum device: HarmonyOS 6.0.2, API 22.
- Build tools: DevEco Studio with HarmonyOS SDK API 26 or later; set
  `DEVECO_SDK_HOME` to DevEco's `sdk` directory.
- The project currently targets API 26. Accepting newer installed SDKs does not
  change the minimum device version or the target API automatically.
- Native dependencies are pinned: Lynx/services 3.9.0, ImageKnifePro 1.0.9 and
  stable PrimJS 3.8.0. Keep the engine version paired with Lynx; do not replace
  it with an unrelated latest major version.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter create-sparkling-app build
pnpm test:harmony-runtime
pnpm build:harmony-runtime
pnpm verify:harmony-template --runtime .e2e-artifacts/harmony/sparkling-runtime-2.1.0-rc.12.har
```

The build produces `.e2e-artifacts/harmony/sparkling-runtime-<version>.har`.
The consumer verification creates fresh default and HarmonyOS apps, checks the
selected hosts and scripts, installs the HAR into a disposable app, installs
that app's npm dependencies independently, and builds an unsigned HAP. The
committed template always uses the registry version. Only this pre-publication
verification substitutes a local archive.

The Node unit tests execute the actual `Routes.ets`, `Pipe.ets` and
`PageLifecycle.ets` sources with platform adapters. They cover route validation,
container ownership, replacement success/failure, storage isolation/expiry,
bridge errors and lifecycle ordering. Native ArkTS type checks and package
integration are covered by the HAR and HAP builds. Device checks on API 22 and
API 26 remain necessary for gestures, native engine loading and rendering.

## Versioning and publication

`node scripts/sync-harmony-version.mjs` aligns the HAR and template dependency
with the repository version. Both release version-update commands call it;
`--check` verifies the manifests without changing them. Publish the runtime
version before releasing a template that refers to it.

The `HarmonyOS runtime package` workflow builds and uploads the HAR. It requires
a Windows self-hosted runner labelled `harmonyos`, with DevEco Studio installed
and `DEVECO_SDK_HOME` set. With `publish` enabled, it publishes to OHPM using
the repository secrets `OHPM_PUBLISH_ID` and `OHPM_PRIVATE_KEY`. The publishing
identity must own the `@sparkling` group. Without `publish`, the workflow only
tests, builds and uploads the artifact. Prereleases use the `rc` tag.

To publish a reviewed archive locally, use the DevEco OHPM CLI:

```sh
ohpm publish sparkling-runtime-<version>.har --tag rc --publish_id <id> --key_path <key>
```

After publishing, applications can upgrade the version in
`harmony/entry/oh-package.json5`, run `ohpm install --all` from `harmony/`, and
rebuild. Media methods, method autolinking and hot reload remain follow-up work.
