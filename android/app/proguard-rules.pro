# Minification is off in app/build.gradle.kts. If you turn it on, keep the
# methods the page calls through window.BikeBridge.
-keepclassmembers class io.github.qwsae10.pedaltheworld.BikeBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
