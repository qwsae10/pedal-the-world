// Top-level build file. Kotlin support is built into the Android Gradle plugin
// from AGP 9.0, so there is no separate org.jetbrains.kotlin.android plugin here.
//
// GeckoView is built with a newer Kotlin than the plugin's default, and an older
// compiler cannot read its classes. Putting a newer Kotlin Gradle plugin on the
// build classpath is the documented way to raise the version AGP uses.
buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
    }
}

plugins {
    id("com.android.application") version "9.5.3" apply false
}
