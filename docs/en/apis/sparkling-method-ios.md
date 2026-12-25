# Sparkling Method SDK - iOS

Sparkling Method SDK is the native "pipe"/bridge layer that enables **JS ↔ native** method calls on iOS.
Sparkling method packages like `sparkling-navigation` and `sparkling-storage` call into this layer.

## Concepts

- **Method name**: a string like `router.open` or `storage.setItem`.
- **Native implementation**: iOS code that registers a handler for a method name.
- **Pipe/bridge wiring**: Sparkling containers set up the bridge automatically when you create a Lynx container.

## Register methods (global or local)

The core types are:
- `SPKMethod`: base class for method implementations
- `SPKMethodModel`: base class for parameters and results
- `SPKMethodRuntime`: finds and runs methods, and publishes events
- `SPKMethodRegistry`: holds registered methods

Common patterns:

1) **Declare a global method**. Every container can call it:

```swift
import SparklingMethod

@objc(HelloMethod)
public final class HelloMethod: SPKMethod {
    public override class func methodName() -> String? { "greeting.hello" }
    public override var methodName: String? { Self.methodName() }

    public override func invoke(
        withParamModel paramModel: SPKMethodModel?,
        completionHandler: SPKMethodCompletionHandler?
    ) {
        completionHandler?(nil, nil) // A nil status means success.
    }
}

@SPKGlobalMethod
extension HelloMethod {}
```

Declared methods are registered when the first Sparkling Lynx container is created. The target that uses
`@SPKGlobalMethod` depends on `SparklingMethod/Macros` and must load its compiler plugin. Copy
`pod_target_xcconfig` from
[`Sparkling-Router.podspec`](https://github.com/tiktok/sparkling/blob/main/packages/methods/sparkling-navigation/ios/Sparkling-Router.podspec).

2) **Register a method for one container**, without the macro:

```swift
let context = SPKContext()
context.pipeMethodInstances = [HelloMethod()]
```

3) **Register methods on your own runtime**, for hosts that do not use a Sparkling container:

```swift
let runtime = SPKMethodRuntime()
runtime.registerGlobalMethod(HelloMethod())
runtime.registerDeclaredGlobalMethodsLazily(true) // Finds the @SPKGlobalMethod declarations.
```

## Lynx integration (container wiring)

Sparkling creates one `SPKMethodRuntime` per Lynx container and connects it to the page. Local methods
belong to that container; global methods are shared.

## Migrate from earlier versions

`MethodPipe`, `MethodRegistry` and `PipeMethod` were removed in 2.1.0. Replace `PipeMethod` subclasses with
`SPKMethod` subclasses, and `MethodRegistry.autoRegisterGlobalMethods()` with `@SPKGlobalMethod`.
