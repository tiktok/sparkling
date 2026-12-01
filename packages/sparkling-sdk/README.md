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
pod 'Sparkling'  # Uses latest version
pod 'SparklingMacro'  # Required for SPKExecuteAllPrepareBootTask and macro registration
```

Then run `pod install`.

### HarmonyOS

The [HarmonyOS host and runtime module](../../template/sparkling-app-template/harmony) ship with the app template. The `entry` module depends on the local HAR module `@sparkling/runtime`. Its `UIAbility` initializes Lynx before rendering `SparklingPage`. See the [template build instructions](../../template/sparkling-app-template/README.md#harmonyos).
