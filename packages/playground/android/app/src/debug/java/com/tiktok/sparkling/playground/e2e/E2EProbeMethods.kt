// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
package com.tiktok.sparkling.playground.e2e

import com.tiktok.sparkling.method.registry.core.BridgePlatformType
import com.tiktok.sparkling.method.registry.core.IDLBridgeMethod
import com.tiktok.sparkling.method.registry.core.SparklingBridgeManager
import com.tiktok.sparkling.method.registry.core.annotation.IDLMethodName
import com.tiktok.sparkling.method.registry.core.annotation.IDLMethodParamField
import com.tiktok.sparkling.method.registry.core.annotation.IDLMethodParamModel
import com.tiktok.sparkling.method.registry.core.annotation.IDLMethodResultModel
import com.tiktok.sparkling.method.registry.core.base.AbsSparklingIDLMethod
import com.tiktok.sparkling.method.registry.core.model.idl.CompletionBlock
import com.tiktok.sparkling.method.registry.core.model.idl.IDLMethodBaseParamModel
import com.tiktok.sparkling.method.registry.core.model.idl.IDLMethodBaseResultModel
import com.tiktok.sparkling.method.registry.core.utils.createXModel
import org.json.JSONArray
import org.json.JSONObject

/**
 * Debug-only JSB methods used by the E2E JSB suite (src/lib/jsbSuite.ts).
 *
 * - `e2e.echo` returns the `payload` it received as JSON, so the suite can check
 *   that params survive JS -> native -> JS unchanged.
 * - `e2e.emitEvent` sends `e2e.probeEvent` back to the calling container, so the
 *   suite can check native -> JS events delivered to `pipe.on`.
 *
 * Mirrored on iOS by SparklingGo/E2E/E2EProbeMethods.swift.
 */
object E2EProbeMethods {
    const val EVENT_NAME = "e2e.probeEvent"

    fun register() {
        SparklingBridgeManager.registerIDLMethod("e2e.echo", clazz = E2EEchoMethod::class.java) { E2EEchoMethod() }
        SparklingBridgeManager.registerIDLMethod("e2e.emitEvent", clazz = E2EEmitEventMethod::class.java) { E2EEmitEventMethod() }
    }

    internal fun toJsonValue(value: Any?): Any? =
        when (value) {
            null -> {
                JSONObject.NULL
            }

            is Map<*, *> -> {
                val obj = JSONObject()
                value.forEach { (k, v) -> obj.put(k.toString(), toJsonValue(v)) }
                obj
            }

            is Iterable<*> -> {
                val arr = JSONArray()
                value.forEach { arr.put(toJsonValue(it)) }
                arr
            }

            is Array<*> -> {
                toJsonValue(value.toList())
            }

            else -> {
                value
            }
        }
}

abstract class AbsE2EEchoMethodIDL : AbsSparklingIDLMethod<AbsE2EEchoMethodIDL.ParamModel, AbsE2EEchoMethodIDL.ResultModel>() {
    @IDLMethodName(name = "e2e.echo", params = ["payload"], results = ["payloadJson"])
    final override val name: String = "e2e.echo"

    @IDLMethodParamModel
    interface ParamModel : IDLMethodBaseParamModel {
        @get:IDLMethodParamField(required = false, isGetter = true, keyPath = "payload")
        val payload: Map<String, Any>?
    }

    @IDLMethodResultModel
    interface ResultModel : IDLMethodBaseResultModel {
        @get:IDLMethodParamField(required = false, isGetter = true, keyPath = "payloadJson")
        @set:IDLMethodParamField(required = false, isGetter = false, keyPath = "payloadJson")
        var payloadJson: String?
    }
}

class E2EEchoMethod : AbsE2EEchoMethodIDL() {
    override fun handle(
        params: ParamModel,
        callback: CompletionBlock<ResultModel>,
        type: BridgePlatformType,
    ) {
        val json = params.payload?.let { E2EProbeMethods.toJsonValue(it).toString() }
        callback.onSuccess(
            ResultModel::class.java.createXModel().apply {
                payloadJson = json
            },
        )
    }
}

abstract class AbsE2EEmitEventMethodIDL : AbsSparklingIDLMethod<AbsE2EEmitEventMethodIDL.ParamModel, AbsE2EEmitEventMethodIDL.ResultModel>() {
    @IDLMethodName(name = "e2e.emitEvent", params = ["token"])
    final override val name: String = "e2e.emitEvent"

    @IDLMethodParamModel
    interface ParamModel : IDLMethodBaseParamModel {
        @get:IDLMethodParamField(required = true, isGetter = true, keyPath = "token")
        val token: String
    }

    @IDLMethodResultModel
    interface ResultModel : IDLMethodBaseResultModel
}

class E2EEmitEventMethod : AbsE2EEmitEventMethodIDL() {
    override fun handle(
        params: ParamModel,
        callback: CompletionBlock<ResultModel>,
        type: BridgePlatformType,
    ) {
        val bridgeContext =
            getSDKContext()
                ?: return callback.onFailure(IDLBridgeMethod.FAIL, "Bridge context is not available")
        bridgeContext.sendEvent(E2EProbeMethods.EVENT_NAME, JSONObject().put("token", params.token))
        callback.onSuccess(ResultModel::class.java.createXModel())
    }
}
