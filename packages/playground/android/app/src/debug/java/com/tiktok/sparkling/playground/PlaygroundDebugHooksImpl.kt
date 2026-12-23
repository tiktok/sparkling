// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
package com.tiktok.sparkling.playground

import android.app.Application
import android.content.Context
import com.lynx.tasm.LynxEnvKey
import com.lynx.tasm.behavior.Behavior
import com.lynx.tasm.behavior.LynxContext
import com.lynx.tasm.behavior.shadow.ShadowNode
import com.lynx.tasm.behavior.shadow.text.TextShadowNode
import com.lynx.tasm.behavior.ui.LynxUI
import com.lynx.tasm.behavior.ui.text.UIText
import com.lynx.tasm.behavior.ui.view.UIComponent
import com.lynx.tasm.behavior.ui.view.UIView
import com.lynx.tasm.service.ILynxTrailService
import com.lynx.tasm.service.IServiceProvider
import com.lynx.tasm.service.LynxServiceCenter
import com.tiktok.sparkling.SparklingContext
import com.tiktok.sparkling.debugtool.SparklingDebugTool
import com.tiktok.sparkling.hybridkit.config.LogConfig
import com.tiktok.sparkling.hybridkit.config.SparklingHybridConfig
import com.tiktok.sparkling.hybridkit.config.SparklingLynxConfig
import com.tiktok.sparkling.hybridkit.utils.HybridLogger
import com.tiktok.sparkling.hybridkit.utils.LogLevel
import com.tiktok.sparkling.playground.e2e.E2EProbeMethods

/**
 * Debug-only host wiring. The debug tool now auto-installs the JS-console
 * sink, GlobalProps provider, and Sparkling Method observer when
 * [SparklingDebugTool.init] runs with `enableFloatingBall = true`, so the
 * host only needs to forward host-side logs (HybridLogger) into the console
 * store.
 *
 * Also disables Lynx lazy accessibility init (`enable_lazy_init_a11y = false`)
 * and UI flattening for `view`/`text`/`component` in debug builds so Lynx
 * creates real Android views with `CustomAccessibilityDelegateCompat` without
 * requiring TalkBack Touch Exploration, allowing UI automation tools
 * (UiAutomator / Maestro) to inspect and interact with Lynx elements.
 */
class PlaygroundDebugHooksImpl : PlaygroundDebugHooks {
    override fun configureMainPage(
        context: Context,
        page: SparklingContext,
        initialDataJson: String,
    ) {
        val scheme = DebugDevUrlSupport.buildMainPageScheme(context)
        page.scheme = scheme
        page.sparklingUIProvider = DebugSparklingUiProvider(initialDataJson, scheme)
    }

    override fun onApplicationCreate(application: Application) {
        registerDebugAccessibilityTrailService()
        // Debug-only JSB methods exercised by the E2E JSB suite (jsb-suite page).
        E2EProbeMethods.register()
        SparklingDebugTool.init(
            application,
            SparklingDebugTool.Config(
                enableJsConsole = true,
                enableFloatingBall = true,
            ),
        )
    }

    override fun configureLynxConfig(builder: SparklingLynxConfig.Builder) {
        builder.setAdditionInit {
            addBehavior(
                object : Behavior("view", false, true) {
                    override fun createUIWithParams(
                        context: LynxContext,
                        params: Any?,
                    ): LynxUI<*> = UIView(context, params)
                },
            )
            addBehavior(
                object : Behavior("text", false, true) {
                    override fun createUIWithParams(
                        context: LynxContext,
                        params: Any?,
                    ): LynxUI<*> = UIText(context, params)

                    override fun createShadowNode(): ShadowNode = TextShadowNode()
                },
            )
            addBehavior(
                object : Behavior("component", false, true) {
                    override fun createUIWithParams(
                        context: LynxContext,
                        params: Any?,
                    ): LynxUI<*> = UIComponent(context, params)
                },
            )
        }
    }

    private fun registerDebugAccessibilityTrailService() {
        val lazyA11yKey = LynxEnvKey.ENABLE_LAZY_INIT_A11Y.description
        LynxServiceCenter.inst().registerService(
            object : ILynxTrailService {
                override fun getServiceClass(): Class<out IServiceProvider> = ILynxTrailService::class.java

                override fun stringValueForTrailKey(key: String): String? = if (key == lazyA11yKey) "false" else null

                override fun objectValueForTrailKey(key: String): Any? = if (key == lazyA11yKey) "false" else null

                override fun getAllValues(): MutableMap<String, Any> = mutableMapOf(lazyA11yKey to "false")
            },
        )
    }

    override fun configureHybridConfig(builder: SparklingHybridConfig.Builder) {
        builder.setLogConfig(
            LogConfig(
                object : HybridLogger {
                    override fun onLog(
                        msg: String,
                        logLevel: LogLevel,
                        tag: String,
                    ) {
                        SparklingDebugTool.recordConsoleLine(logLevel.name, tag, msg)
                    }

                    override fun onReject(
                        e: Throwable,
                        extraMsg: String,
                        tag: String,
                    ) {
                        val suffix = if (extraMsg.isBlank()) e.message.orEmpty() else "$extraMsg ${e.message.orEmpty()}".trim()
                        SparklingDebugTool.recordConsoleLine("E", tag, suffix)
                    }
                },
            ),
        )
    }
}
