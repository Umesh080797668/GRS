import java.io.FileInputStream
import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val keystorePropertiesFile = rootProject.file("key.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    FileInputStream(keystorePropertiesFile).use { keystoreProperties.load(it) }
}

val releaseKeyAlias = keystoreProperties.getProperty("keyAlias")?.trim().orEmpty()
val releaseKeyPassword = keystoreProperties.getProperty("keyPassword")?.trim().orEmpty()
val releaseStorePassword = keystoreProperties.getProperty("storePassword")?.trim().orEmpty()
val releaseStoreFilePath = keystoreProperties.getProperty("storeFile")?.trim().orEmpty()
val releaseStoreFile = if (releaseStoreFilePath.isNotEmpty()) file(releaseStoreFilePath) else null
val hasValidReleaseKeystore =
    keystorePropertiesFile.exists() &&
    releaseKeyAlias.isNotEmpty() &&
    releaseKeyPassword.isNotEmpty() &&
    releaseStorePassword.isNotEmpty() &&
    releaseStoreFile != null &&
    releaseStoreFile.exists()

// --dart-define=VOICE_INPUT=false builds an APK without the voice feature.
val dartDefines: List<String> = (project.findProperty("dart-defines") as String?)
    ?.split(",")
    ?.map { String(Base64.getDecoder().decode(it)) }
    ?: emptyList()
val voiceEnabled = "VOICE_INPUT=false" !in dartDefines

// --dart-define=APP_ENV=training builds the Training (sandbox) app. It has its own application ID, so it installs
// beside the real app and shares no data with it. See docs/runbooks/training-mode.md.
val isTraining = "APP_ENV=training" in dartDefines
if (isTraining) {
    val apiUrl = dartDefines.firstOrNull { it.startsWith("API_BASE_URL=") }?.substringAfter("=").orEmpty()
    if (!apiUrl.startsWith("https://") || apiUrl.contains("grs-umber-eight.vercel.app")) {
        throw GradleException("A Training build needs --dart-define=API_BASE_URL=https://<training API>, never the live one.")
    }
}
val namePrefix = if (isTraining) "GRS Training" else "GRS"

android {
    namespace = "lk.gov.grs.mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    // Offline voice models are packaged straight from the workspace (they are
    // gitignored). Without the folder the build still works and the app offers
    // a download instead.
    val voiceModels = file("../../scripts/voice-models")
    if (voiceEnabled && voiceModels.resolve("manifest.json").exists()) {
        sourceSets.getByName("main").assets.srcDir(voiceModels)
    } else if (voiceEnabled) {
        logger.warn("Voice models not found in scripts/voice-models: building without them.")
    }

    if (!voiceEnabled) {
        // Drop the speech engine libraries and the microphone permission.
        packaging.jniLibs.excludes += listOf("**/libsherpa-onnx*.so", "**/libonnxruntime*.so")
        sourceSets.getByName("release").manifest.srcFile("src/novoice/AndroidManifest.xml")
    }

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        // Flavor suffixes are appended to this.
        applicationId = if (isTraining) "lk.gov.grs.mobile.training" else "lk.gov.grs.mobile"
        minSdk = 29
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // One APK per mobile level, plus "full" = the original all-in-one app.
    // "full" keeps the original applicationId so existing installs upgrade in place.
    flavorDimensions += "level"
    productFlavors {
        create("full") {
            dimension = "level"
            resValue("string", "app_name", "$namePrefix Mobile")
        }
        create("sda") {
            dimension = "level"
            applicationIdSuffix = ".sda"
            resValue("string", "app_name", "$namePrefix SDA")
        }
        create("dc") {
            dimension = "level"
            applicationIdSuffix = ".dc"
            resValue("string", "app_name", "$namePrefix DC")
        }
        create("cdc") {
            dimension = "level"
            applicationIdSuffix = ".cdc"
            resValue("string", "app_name", "$namePrefix CDC")
        }
        create("team") {
            dimension = "level"
            applicationIdSuffix = ".team"
            resValue("string", "app_name", "$namePrefix Team")
        }
    }

    signingConfigs {
        create("release") {
            if (hasValidReleaseKeystore) {
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                storeFile = releaseStoreFile
                storePassword = releaseStorePassword
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
                rootProject.file("proguard-rules.pro")
            )
        }
    }
}

tasks.matching {
    it.name.contains("Release", ignoreCase = true) &&
    (it.name.startsWith("assemble") || it.name.startsWith("bundle") || it.name.startsWith("package"))
}.configureEach {
    doFirst {
        if (!hasValidReleaseKeystore) {
            throw GradleException(
                "Release build failed: Release APKs must be signed with the official keystore configured in key.properties (storeFile, storePassword, keyAlias, keyPassword). Fallback to debug key is strictly prohibited per security policy."
            )
        }
    }
}

flutter {
    source = "../.."
}


// Reproducible builds: resolved versions are recorded in app/gradle.lockfile.
// Regenerate after dependency or Flutter SDK changes: bash scripts/lock-gradle.sh
dependencyLocking {
    lockAllConfigurations()
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}
