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
/// The app registers both explicitly at launch, so the app target does not need
/// the `@SPKGlobalMethod` compiler plugin.
/// Mirrored on Android by app/src/debug/.../e2e/E2EProbeMethods.kt.
enum E2EProbe {
    static let eventName = "e2e.probeEvent"

    static func registerMethods() {
        // Every runtime shares the process-wide global registry.
        let runtime = SPKMethodRuntime()
        runtime.registerGlobalMethod(E2EEchoMethod())
        runtime.registerGlobalMethod(E2EEmitEventMethod())
    }

    static func status(_ code: SPKMethodStatusCode, _ message: String) -> SPKMethodStatus {
        let status = SPKMethodStatus(statusCode: code)
        status.message = message
        return status
    }
}

@objc(E2EEchoMethod)
final class E2EEchoMethod: SPKMethod {
    override class func methodName() -> String? { "e2e.echo" }
    override var methodName: String? { Self.methodName() }
    override var paramModelClass: (any SPKMethodModelProtocol.Type)? { E2EEchoMethodParamModel.self }
    override var resultModelClass: AnyClass? { E2EEchoMethodResultModel.self }

    override func invoke(withParamModel paramModel: SPKMethodModel?, completionHandler: SPKMethodCompletionHandler?) {
        guard let params = paramModel as? E2EEchoMethodParamModel else {
            completionHandler?(nil, E2EProbe.status(.invalidParameter, "Invalid parameter model type"))
            return
        }
        guard let result = E2EEchoMethodResultModel() else {
            completionHandler?(nil, E2EProbe.status(.failed, "Unable to create echo result"))
            return
        }
        if let payload = params.payload {
            guard JSONSerialization.isValidJSONObject(payload),
                let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys])
            else {
                completionHandler?(nil, E2EProbe.status(.failed, "payload is not JSON serializable"))
                return
            }
            result.payloadJson = String(data: data, encoding: .utf8)
        }
        completionHandler?(result, nil)
    }
}

@objc(E2EEchoMethodParamModel)
final class E2EEchoMethodParamModel: SPKMethodModel {
    @objc var payload: NSDictionary?

    override class func jsonKeyPathsByPropertyKey() -> [AnyHashable: Any] {
        ["payload": "payload"]
    }
}

@objc(E2EEchoMethodResultModel)
final class E2EEchoMethodResultModel: SPKMethodModel {
    @objc var payloadJson: String?

    override class func jsonKeyPathsByPropertyKey() -> [AnyHashable: Any] {
        ["payloadJson": "payloadJson"]
    }
}

@objc(E2EEmitEventMethod)
final class E2EEmitEventMethod: SPKMethod {
    override class func methodName() -> String? { "e2e.emitEvent" }
    override var methodName: String? { Self.methodName() }
    override var paramModelClass: (any SPKMethodModelProtocol.Type)? { E2EEmitEventMethodParamModel.self }

    override func invoke(withParamModel paramModel: SPKMethodModel?, completionHandler: SPKMethodCompletionHandler?) {
        guard let token = (paramModel as? E2EEmitEventMethodParamModel)?.token, !token.isEmpty else {
            completionHandler?(nil, E2EProbe.status(.invalidParameter, "token is required"))
            return
        }
        guard let lynxView = paramModel?.spk_callingContainer as? SPKWrapperLynxView else {
            completionHandler?(nil, E2EProbe.status(.failed, "Calling container is not a SPKWrapperLynxView"))
            return
        }
        DispatchQueue.main.async {
            lynxView.send(event: E2EProbe.eventName, params: ["token": token], callback: nil)
            completionHandler?(nil, nil)
        }
    }
}

@objc(E2EEmitEventMethodParamModel)
final class E2EEmitEventMethodParamModel: SPKMethodModel {
    @objc var token: String?

    override class func requiredKeyPaths() -> Set<String>? { ["token"] }
    override class func jsonKeyPathsByPropertyKey() -> [AnyHashable: Any] {
        ["token": "token"]
    }
}
#endif
