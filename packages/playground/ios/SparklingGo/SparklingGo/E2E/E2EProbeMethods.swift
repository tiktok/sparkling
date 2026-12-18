// Copyright 2026 The Sparkling Authors. All rights reserved.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.

#if DEBUG
import Foundation
import Sparkling
import SparklingMethod

/// Debug-only JSB methods used by the E2E JSB suite (src/lib/jsbSuite.ts).
///
/// - `e2e.echo` returns the `payload` it received as JSON, so the suite can check
///   that params survive JS -> native -> JS unchanged.
/// - `e2e.emitEvent` sends `e2e.probeEvent` back to the calling container, so the
///   suite can check native -> JS events delivered to `pipe.on`.
///
/// Both are picked up by `MethodRegistry.autoRegisterGlobalMethods()`.
/// Mirrored on Android by app/src/debug/.../e2e/E2EProbeMethods.kt.
enum E2EProbe {
    static let eventName = "e2e.probeEvent"
}

@objc(E2EEchoMethod)
public final class E2EEchoMethod: PipeMethod {
    public override var methodName: String {
        return "e2e.echo"
    }

    public override class func methodName() -> String {
        return "e2e.echo"
    }

    @objc public override var paramsModelClass: AnyClass {
        return E2EEchoMethodParamModel.self
    }

    @objc public override var resultModelClass: AnyClass {
        return E2EEchoMethodResultModel.self
    }

    @objc public override func call(withParamModel paramModel: Any, completionHandler: CompletionHandlerProtocol) {
        guard let typedParamModel = paramModel as? E2EEchoMethodParamModel else {
            completionHandler.handleCompletion(status: .invalidParameter(message: "Invalid parameter model type"), result: nil)
            return
        }
        let result = E2EEchoMethodResultModel()
        if let payload = typedParamModel.payload {
            guard JSONSerialization.isValidJSONObject(payload),
                let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys])
            else {
                completionHandler.handleCompletion(status: .failed(message: "payload is not JSON serializable"), result: nil)
                return
            }
            result.payloadJson = String(data: data, encoding: .utf8)
        }
        completionHandler.handleCompletion(status: .succeeded(), result: result)
    }
}

@objc(E2EEchoMethodParamModel)
public class E2EEchoMethodParamModel: SPKMethodModel {
    @objc public var payload: [String: Any]?

    @objc public override class func jsonKeyPathsByPropertyKey() -> [AnyHashable: Any] {
        return ["payload": "payload"]
    }
}

@objc(E2EEchoMethodResultModel)
public class E2EEchoMethodResultModel: SPKMethodModel {
    @objc public var payloadJson: String?

    @objc public override class func jsonKeyPathsByPropertyKey() -> [AnyHashable: Any] {
        return ["payloadJson": "payloadJson"]
    }
}

@objc(E2EEmitEventMethod)
public final class E2EEmitEventMethod: PipeMethod {
    public override var methodName: String {
        return "e2e.emitEvent"
    }

    public override class func methodName() -> String {
        return "e2e.emitEvent"
    }

    @objc public override var paramsModelClass: AnyClass {
        return E2EEmitEventMethodParamModel.self
    }

    @objc public override var resultModelClass: AnyClass {
        return EmptyMethodModelClass.self
    }

    @objc public override func call(withParamModel paramModel: Any, completionHandler: CompletionHandlerProtocol) {
        guard let typedParamModel = paramModel as? E2EEmitEventMethodParamModel,
            let token = typedParamModel.token, !token.isEmpty
        else {
            completionHandler.handleCompletion(status: .invalidParameter(message: "token is required"), result: nil)
            return
        }
        guard let lynxView = typedParamModel.context?.pipeContainer as? SPKWrapperLynxView else {
            completionHandler.handleCompletion(status: .failed(message: "Calling container is not a SPKWrapperLynxView"), result: nil)
            return
        }
        DispatchQueue.main.async {
            lynxView.send(event: E2EProbe.eventName, params: ["token": token], callback: nil)
            completionHandler.handleCompletion(status: .succeeded(), result: nil)
        }
    }
}

@objc(E2EEmitEventMethodParamModel)
public class E2EEmitEventMethodParamModel: SPKMethodModel {
    public override class func requiredKeyPaths() -> Set<String>? {
        return ["token"]
    }

    @objc public var token: String?

    @objc public override class func jsonKeyPathsByPropertyKey() -> [AnyHashable: Any] {
        return ["token": "token"]
    }
}
#endif
