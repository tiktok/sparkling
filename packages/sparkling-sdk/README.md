# sparkling-sdk

[![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](../../LICENSE)

Sparkling provides native hosts for Lynx-based applications on Android, iOS and HarmonyOS.

## Platform Support

| Platform | Minimum Version |
|----------|----------------|
| Android  | API 21+ |
| iOS      | iOS 12+ |
| HarmonyOS | 6.0.2 (API 22) |

## Installation

### Android

Add the SDK to your `build.gradle.kts`:

```kotlin
dependencies {
    implementation("com.tiktok.sparkling:sparkling:+")  // Use latest version
}
```

### iOS

Add to your `Podfile`:

```ruby
source 'https://raw.githubusercontent.com/tiktok/sparkling/pod-specs/'
source 'https://cdn.cocoapods.org/'

pod 'Sparkling'  # Uses latest version
pod 'SparklingMacro'  # Required for SPKExecuteAllPrepareBootTask and macro registration
```

Then run `pod install`.

### HarmonyOS

HarmonyOS is optional when creating an app: pass `--platforms android,ios,harmony`.
The template's `entry` module depends on a published version of the OHPM HAR
package `@sparkling/runtime`; the reusable runtime source is maintained under
[`harmony/`](./harmony). Upgrading that dependency delivers runtime fixes to
existing apps. `UIAbility` initializes Lynx before rendering `SparklingPage`.

The minimum device API is **22**; building requires SDK API **26 or later**.
See the [template build instructions](../../extensions/harmony/template/harmony.md)
and the [runtime build, test and publishing guide](./harmony/README.md).
