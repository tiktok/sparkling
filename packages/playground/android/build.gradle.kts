import org.gradle.api.tasks.testing.Test
import org.jetbrains.kotlin.gradle.tasks.KotlinCompile
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption

plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.android.library) apply false
    alias(libs.plugins.kotlin.kapt) apply false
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

val robolectricMirrorUrl = "https://maven-central.storage-download.googleapis.com/maven2"
val robolectricM2Dir = layout.buildDirectory.dir("robolectric-m2")
val customMavenRepoLocal = System.getProperty("maven.repo.local")?.takeIf { it.isNotBlank() }
val customRobolectricRepoUrl =
    System.getProperty("robolectric.dependency.repo.url")?.takeIf { it.isNotBlank() }

val robolectricSdkVersions =
    listOf(
        "4.4_r1-robolectric-r2-i4",
        "5.0.2_r3-robolectric-r0-i4",
        "9-robolectric-4913185-2-i4",
        "13-robolectric-9030017-i4",
        "14-robolectric-10818077-i4",
    )

// Pre-resolve Robolectric's pre-instrumented Android SDK jars through Gradle so they
// benefit from Gradle's HTTP retries, mirror fallback, and CI dependency cache instead
// of being fetched at JUnit runtime by Robolectric's uncached HttpURLConnection fetcher.
// Use one configuration per version because Gradle collapses multiple versions of the
// same module inside a single configuration down to the highest version.
val robolectricSdkConfigs =
    robolectricSdkVersions.mapIndexed { idx, version ->
        configurations
            .create("robolectricSdk$idx") {
                isCanBeConsumed = false
                isCanBeResolved = true
                isTransitive = false
            }.also { cfg ->
                dependencies.add(cfg.name, "org.robolectric:android-all-instrumented:$version")
            }
    }

val prepareRobolectricSdks by tasks.registering {
    robolectricSdkConfigs.forEach { inputs.files(it) }
    outputs.dir(robolectricM2Dir)

    doLast {
        val repoRoot = robolectricM2Dir.get().asFile.toPath()
        Files.createDirectories(repoRoot)
        robolectricSdkConfigs.forEach { cfg ->
            cfg.resolvedConfiguration.resolvedArtifacts.forEach { artifact ->
                val id = artifact.moduleVersion.id
                val relDir = "${id.group.replace('.', '/')}/${id.name}/${id.version}"
                val targetDir = repoRoot.resolve(relDir)
                Files.createDirectories(targetDir)
                val targetFile = targetDir.resolve("${id.name}-${id.version}.${artifact.extension}")
                val sourceFile = artifact.file.toPath().toAbsolutePath()
                val alreadyLinked =
                    Files.isSymbolicLink(targetFile) &&
                        Files.exists(targetFile) &&
                        runCatching { Files.readSymbolicLink(targetFile) == sourceFile }.getOrDefault(false)
                if (!alreadyLinked) {
                    Files.deleteIfExists(targetFile)
                    try {
                        Files.createSymbolicLink(targetFile, sourceFile)
                    } catch (_: UnsupportedOperationException) {
                        Files.copy(sourceFile, targetFile, StandardCopyOption.REPLACE_EXISTING)
                    } catch (_: IOException) {
                        Files.copy(sourceFile, targetFile, StandardCopyOption.REPLACE_EXISTING)
                    }
                }
            }
        }
    }
}

// Apply centralized Maven Publish config for all subprojects (safe-guarded for library modules)
subprojects {
    apply(from = "$rootDir/publish.gradle")

    tasks.withType<KotlinCompile>().configureEach {
        kotlinOptions.jvmTarget = "11"
    }

    tasks.withType<Test>().configureEach {
        if (customMavenRepoLocal == null) {
            dependsOn(prepareRobolectricSdks)
        }
        systemProperty(
            "maven.repo.local",
            customMavenRepoLocal ?: robolectricM2Dir.get().asFile.absolutePath,
        )
        systemProperty(
            "robolectric.dependency.repo.url",
            customRobolectricRepoUrl ?: robolectricMirrorUrl,
        )
    }

    configurations.configureEach {
        resolutionStrategy.dependencySubstitution {
            substitute(module("com.tiktok.sparkling:sparkling-method"))
                .using(project(":sparkling-method"))
                .because("Use the local sparkling-method project when building the workspace playground")
        }
    }
}
