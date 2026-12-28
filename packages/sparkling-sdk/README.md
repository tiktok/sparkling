# sparkling-sdk

[![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](../../LICENSE)

Native Android and iOS SDK for the Sparkling Framework, providing the core runtime for Lynx-based hybrid applications.

## Platform Support

| Platform | Minimum Version |
|----------|----------------|
| Android  | API 21+ |
| iOS      | iOS 15+ |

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
source 'https://github.com/lynx-family/Specs.git'
source 'https://raw.githubusercontent.com/tiktok/sparkling/pod-specs/'
source 'https://cdn.cocoapods.org/'

pod 'Sparkling', '2.1.0-rc.39'
pod 'SparklingMacro', '2.1.0-rc.39'  # Required for SPKExecuteAllPrepareBootTask and macro registration
```

The app also needs Lynx pods and a few Podfile settings. Copy the complete `Podfile` from
[Integrate Sparkling into an existing app](../../docs/en/guide/get-started/integrate-sparkling-into-existing-app.mdx),
then run `pod install`.
