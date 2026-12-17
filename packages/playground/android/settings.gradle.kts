pluginManagement {
    repositories {
        mavenLocal()
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

buildscript {
    repositories {
        mavenLocal()
        google()
        mavenCentral()
    }
    dependencies {
        classpath("org.lynxsdk.lynx:lynx-library-plugin:3.9.0")
    }
}

apply(plugin = "org.lynxsdk.library-settings")

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        // Resolve Robolectric's pre-instrumented Android SDK jars from Google's
        // Maven Central mirror first to avoid transient HTTP failures against
        // repo1.maven.org on cloud CI runners, with mavenCentral() as fallback.
        maven {
            name = "GoogleMavenCentralMirror"
            url = uri("https://maven-central.storage-download.googleapis.com/maven2")
            content {
                includeModule("org.robolectric", "android-all-instrumented")
            }
        }
        mavenCentral()
    }
}

rootProject.name = "Sparkling"
include(":app")
include(":sparkling")
project(":sparkling").projectDir = file("../../../packages/sparkling-sdk/android/sparkling")
include(":sparkling-method")
project(":sparkling-method").projectDir = file("../../../packages/sparkling-method/android")

// BEGIN SPARKLING AUTOLINK
val sparklingAutolinkProjects =
    listOf<Pair<String, java.io.File>>(
        "sparkling-debug-tool" to file("../../sparkling-debug-tool/android"),
        "sparkling-media" to file("../../methods/sparkling-media/android"),
        "sparkling-navigation" to file("../../methods/sparkling-navigation/android"),
        "sparkling-storage" to file("../../methods/sparkling-storage/android"),
    )
sparklingAutolinkProjects.forEach { (name, dir) ->
    include(":$name")
    project(":$name").projectDir = dir
}
// END SPARKLING AUTOLINK
