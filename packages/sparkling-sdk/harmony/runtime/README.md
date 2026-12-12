# @sparkling/runtime

Sparkling's HarmonyOS runtime for packaged Lynx pages, navigation, persistent
storage and page/app lifecycle events. Requires device API 22 or later and a
build SDK with API 26 or later.

Install a published version with OHPM in your application's `entry` module:

```sh
ohpm install @sparkling/runtime@2.1.0-rc.12
```

Initialize the runtime in `UIAbility.onCreate` with
`initializeSparkling(context)`. The package exports `SparklingPage`,
`SparklingPathStack`, `PageRoute`, `PageLifecycle`, and method registry/result
types. The starter template contains a complete host integration.

Upgrade the OHPM dependency and rebuild to receive runtime fixes. Runtime
source, tests, compatibility details and publishing instructions live in
`packages/sparkling-sdk/harmony` in https://github.com/tiktok/sparkling.

The runtime pins Lynx/services 3.9.0 and stable PrimJS 3.8.0. Native media
methods, method autolinking and dev-server hot reload are not implemented yet.
