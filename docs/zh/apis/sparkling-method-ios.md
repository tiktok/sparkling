# Sparkling Method SDK - iOS

Sparkling Method SDK 是 iOS 原生"管道"/桥接层，用于实现 **JS 与原生之间**的方法调用。
Sparkling 方法包（如 `sparkling-navigation` 和 `sparkling-storage`）通过此层进行调用。

## 概念

- **方法名**：如 `router.open` 或 `storage.setItem` 的字符串。
- **原生实现**：为某个方法名注册处理函数的 iOS 代码。
- **管道/桥接绑定**：创建 Lynx 容器时，Sparkling 容器会自动完成桥接的建立。

## 注册方法（全局或局部）

核心类型：
- `SPKMethod`：方法实现的基类
- `SPKMethodModel`：参数和结果的基类
- `SPKMethodRuntime`：查找并执行方法，发布事件
- `SPKMethodRegistry`：存放已注册的方法

常见模式：

1) **声明全局方法**，所有容器都能调用：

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
        completionHandler?(nil, nil) // status 为 nil 表示成功
    }
}

@SPKGlobalMethod
extension HelloMethod {}
```

创建第一个 Sparkling Lynx 容器时，会注册已声明的方法。使用 `@SPKGlobalMethod` 的 Target 需要依赖
`SparklingMethod/Macros`，并加载它的编译插件。请参照
[`Sparkling-Router.podspec`](https://github.com/tiktok/sparkling/blob/main/packages/methods/sparkling-navigation/ios/Sparkling-Router.podspec)
中的 `pod_target_xcconfig`。

2) **只为某个容器注册方法**，不需要宏：

```swift
let context = SPKContext()
context.pipeMethodInstances = [HelloMethod()]
```

3) **在自己的 runtime 上注册方法**，适用于不使用 Sparkling 容器的宿主：

```swift
let runtime = SPKMethodRuntime()
runtime.registerGlobalMethod(HelloMethod())
runtime.registerDeclaredGlobalMethodsLazily(true) // 查找 @SPKGlobalMethod 声明
```

## Lynx 集成（容器绑定）

Sparkling 为每个 Lynx 容器创建一个 `SPKMethodRuntime`，并与页面连接。局部方法只属于该容器，全局方法由所有容器共享。

## 从旧版本迁移

2.1.0 移除了 `MethodPipe`、`MethodRegistry` 和 `PipeMethod`。请把 `PipeMethod` 子类改为 `SPKMethod` 子类，
并用 `@SPKGlobalMethod` 代替 `MethodRegistry.autoRegisterGlobalMethods()`。
