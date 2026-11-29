pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // GeckoView, the Firefox engine the app carries (see app/build.gradle.kts).
        maven { url = uri("https://maven.mozilla.org/maven2/") }
    }
}

rootProject.name = "PedalTheWorld"
include(":app")
