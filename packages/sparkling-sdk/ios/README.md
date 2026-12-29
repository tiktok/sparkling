# Sparkling iOS SDK

iOS framework for hosting Lynx-driven Sparkling content.

## Install (CocoaPods)
Add the local pod from the monorepo, then install:
```ruby
pod 'Sparkling', :path => '../packages/sparkling-sdk/ios/Sparkling'
pod 'SparklingMacro', :path => '../packages/sparkling-sdk/ios/SparklingMacro'
```
```bash
pod install
```

## Minimal setup
```swift
import Sparkling
import SparklingMacro

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        DefaultDIContainerProvider.inject()
        SPKExecuteAllPrepareBootTask()
        return true
    }
}
```

```swift
// Open a Lynx bundle
let result = SPKRouter.open(
    withURL: "hybrid://lynxview_page?bundle=main.lynx.bundle",
    context: nil
)
```

## Bridging Sparkling methods
- Add any generated method podspecs (for example, `Sparkling-Router`, `Sparkling-Storage`,
  or your custom module) beside the Sparkling pod entry before running `pod install`.
- Ensure the bundled Lynx assets built by your web app are copied into the app target so routes above
  can resolve.

## Reference implementation
The iOS project under `template/sparkling-app-template/ios` shows the expected Podfile entries and
application bootstrap for running Sparkling inside a SwiftUI host.

## Requirements

- iOS 15.0+ with Xcode 27
- Swift 5.10+
