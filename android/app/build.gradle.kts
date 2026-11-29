plugins {
    id("com.android.application")
}

// The page the app shows. Release builds always use the hosted game.
val hostedGameUrl = "https://qwsae10.github.io/pedal-the-world/"

// Debug builds can point somewhere else, for example a dev server:
//   ./gradlew installDebug -Ppedal.debugGameUrl=http://localhost:8000/
// or put pedal.debugGameUrl=... in ~/.gradle/gradle.properties.
val debugGameUrl: String = providers.gradleProperty("pedal.debugGameUrl").getOrElse(hostedGameUrl)

android {
    namespace = "io.github.qwsae10.pedaltheworld"
    // 37.2: the newest AndroidX libraries GeckoView brings in need it to compile against.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "io.github.qwsae10.pedaltheworld"
        minSdk = 26
        targetSdk = 36
        versionCode = 2
        versionName = "1.1.0"
        // The bike's screen is 64-bit ARM. One ABI keeps the app near 100 MB instead of several times that.
        ndk { abiFilters += "arm64-v8a" }
        buildConfigField("String", "GAME_URL", "\"$hostedGameUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        getByName("debug") {
            buildConfigField("String", "GAME_URL", "\"$debugGameUrl\"")
        }
        getByName("release") {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    // Store the engine's native libraries compressed: the app is about half the
    // size to copy to the bike, at the cost of a slower first start after install.
    packaging {
        jniLibs { useLegacyPackaging = true }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.activity:activity:1.13.0")
    // The bike's built-in WebView is Chrome 77 (2019) with no way to update it, and
    // neither the game nor Google Maps runs on it. So the app brings its own engine.
    implementation("org.mozilla.geckoview:geckoview-arm64-v8a:161.0.20261118180411")
}
