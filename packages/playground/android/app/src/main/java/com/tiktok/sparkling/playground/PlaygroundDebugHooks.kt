// Copyright (c) 2026 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
package com.tiktok.sparkling.playground

import android.app.Application
import android.content.Context
import com.tiktok.sparkling.SparklingContext
import com.tiktok.sparkling.hybridkit.config.SparklingHybridConfig
import com.tiktok.sparkling.hybridkit.config.SparklingLynxConfig

interface PlaygroundDebugHooks {
    fun onApplicationCreate(application: Application)

    fun configureMainPage(
        context: Context,
        page: SparklingContext,
        initialDataJson: String,
    ) {}

    fun configureLynxConfig(builder: SparklingLynxConfig.Builder) {}

    fun configureHybridConfig(builder: SparklingHybridConfig.Builder)
}

internal fun createPlaygroundDebugHooks(): PlaygroundDebugHooks = PlaygroundDebugHooksImpl()
