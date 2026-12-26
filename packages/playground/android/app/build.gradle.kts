plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.kapt)
    jacoco
}

apply(plugin = "org.lynxsdk.lynx.library-build")

tasks.matching { it.name.startsWith("kaptGenerateStubs") }.configureEach {
    if (this is org.jetbrains.kotlin.gradle.tasks.KotlinCompile) {
        kotlinOptions.jvmTarget = "11"
    }
}

android {
    namespace = "com.tiktok.sparkling.playground"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.tiktok.sparkling.playground"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        val sparklingDevServerHost =
            (project.findProperty("sparklingDevServerHost") as String?) ?: "127.0.0.1"
        val sparklingDevServerPort =
            (project.findProperty("sparklingDevServerPort") as String?) ?: "5969"
        buildConfigField("String", "SPARKLING_DEV_SERVER_HOST", "\"$sparklingDevServerHost\"")
        buildConfigField("int", "SPARKLING_DEV_SERVER_PORT", sparklingDevServerPort)
        val sparklingAbiFilters =
            (project.findProperty("sparklingAbiFilters") as String?)
                ?.split(",")
                ?.map { it.trim() }
                ?.filter { it.isNotEmpty() }
                ?.takeIf { it.isNotEmpty() }
                ?: listOf("armeabi-v7a", "arm64-v8a")
        ndk {
            abiFilters.addAll(sparklingAbiFilters)
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    kotlinOptions {
        jvmTarget = "11"
    }

    buildTypes {
        debug {
            enableAndroidTestCoverage = true
            enableUnitTestCoverage = true
        }
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            isReturnDefaultValues = true
        }
    }
}

dependencies {

    implementation(libs.androidx.core.ktx)
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation(libs.androidx.appcompat)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso.core)

    implementation(project(":sparkling"))
    implementation(libs.retrofit)
    implementation(libs.retrofit.converter.gson)
    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)

    implementation(libs.fresco)
    implementation(libs.fresco.animated.gif)
    implementation(libs.fresco.animated.webp)
    implementation(libs.fresco.webp.support)
    implementation(libs.fresco.animated.base)
    implementation(libs.lynx.xelement)
    implementation(libs.lynx.xelement.input)

    kapt(libs.lynx.processor)

    // BEGIN SPARKLING AUTOLINK
    listOf(
        project(":sparkling-media"),
        project(":sparkling-navigation"),
        project(":sparkling-storage"),
    ).forEach { dep -> add("implementation", dep) }
    debugImplementation(project(":sparkling-debug-tool"))
    // END SPARKLING AUTOLINK
}

tasks.register<JacocoReport>("jacocoTestReport") {
    dependsOn(tasks.named("testDebugUnitTest"))

    reports {
        xml.required.set(true)
        xml.outputLocation.set(layout.buildDirectory.file("reports/jacoco/jacocoTestReport/jacocoTestReport.xml"))
        html.required.set(true)
    }

    val fileFilter =
        listOf(
            "**/R.class",
            "**/R$*.class",
            "**/BuildConfig.*",
            "**/Manifest*.*",
            "**/*Test*.*",
            "android/**/*.*",
            "**/build/**",
            "**/res/**",
            "**/tmp/**",
        )

    val mainSrc = "${project.projectDir}/src/main/java"
    sourceDirectories.setFrom(files(mainSrc))
    val debugJavaTree =
        layout.buildDirectory.dir("intermediates/javac/debug").map { dir ->
            dir.asFileTree.matching {
                exclude(fileFilter)
            }
        }
    classDirectories.setFrom(debugJavaTree)

    val unitTestCoverageExec = layout.buildDirectory.file("outputs/unit_test_code_coverage/debugUnitTest/testDebugUnitTest.exec")
    val jacocoExec = layout.buildDirectory.file("jacoco/testDebugUnitTest.exec")
    executionData.setFrom(files(unitTestCoverageExec, jacocoExec))

    onlyIf {
        executionData.files.any { it.exists() }
    }
    outputs.upToDateWhen { false }
}
