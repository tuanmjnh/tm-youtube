import java.io.File

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

fun escapeForBuildConfig(value: String): String {
    return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
}

val configuredWebOrigin = (project.findProperty("TM_YOUTUBE_ORIGIN") as? String)
    ?.trim()
    ?.takeIf { it.startsWith("https://") }
    ?: "https://tm-youtube.vercel.app"

val configuredAllowedOrigins = (project.findProperty("TM_YOUTUBE_ALLOWED_ORIGINS") as? String)
    ?.trim()
    ?.takeIf { it.isNotBlank() }
    ?: configuredWebOrigin

// Bundled is the release default: the app shell ships in the APK. "remote" stays for
// debug builds that must talk to a live HTTPS origin.
val bundledWebMode = (project.findProperty("TM_ANDROID_WEB_MODE") as? String)
    ?.trim()
    ?.lowercase()
    ?.let { it != "remote" }
    ?: true

val bundledWebAssets = layout.projectDirectory.dir("src/main/assets/www")

android {
    namespace = "com.tmyoutube.companion"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.tmyoutube.companion"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "WEB_APP_ORIGIN", escapeForBuildConfig(configuredWebOrigin))
        buildConfigField("String", "ALLOWED_ORIGINS_CSV", escapeForBuildConfig(configuredAllowedOrigins))
        buildConfigField("boolean", "BUNDLED_WEB_MODE", bundledWebMode.toString())
    }

    signingConfigs {
        val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.trim()
        val keystoreFile = keystorePath?.takeIf { it.isNotEmpty() }?.let { File(it) }
        if (keystoreFile != null && keystoreFile.exists()) {
            create("release") {
                storeFile = keystoreFile
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD").orEmpty()
                keyAlias = System.getenv("ANDROID_KEY_ALIAS").orEmpty()
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD").orEmpty()
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            signingConfig = signingConfigs.findByName("release")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
        }
    }

    androidResources {
        // AAPT drops directories that start with `_` by default (`<dir>_*`).
        // Next.js keeps every CSS and JS file under `_next`, so the default
        // pattern produced an unstyled shell. Keep the rest of the default list.
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

// Fail with an actionable message instead of packaging an empty shell.
if (bundledWebMode) {
    tasks.matching { it.name == "preBuild" }.configureEach {
        doFirst {
            val index = bundledWebAssets.file("index.html").asFile
            if (!index.isFile) {
                throw GradleException(
                    "Bundled frontend missing at ${index.path}. Run `pnpm build:android:web` (or `npm run build:android:web`) before the Gradle build."
                )
            }
        }
    }
}

dependencies {
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.fragment.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons)

    implementation(libs.androidx.webkit)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.biometric)
    implementation(libs.androidx.datastore.preferences)

    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.exoplayer.hls)
    implementation(libs.androidx.media3.session)
    implementation(libs.androidx.media3.common)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.guava)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.org.json)
}
