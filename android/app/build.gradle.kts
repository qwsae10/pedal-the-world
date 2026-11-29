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
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.qwsae10.pedaltheworld"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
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

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.activity:activity:1.13.0")
}
