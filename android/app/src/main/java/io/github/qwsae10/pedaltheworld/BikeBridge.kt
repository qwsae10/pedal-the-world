package io.github.qwsae10.pedaltheworld

import android.webkit.JavascriptInterface

/**
 * Exposed to the page as `window.BikeBridge`.
 *
 * WebView calls these methods on its own background thread, not the UI thread.
 * Each action is handed to [BleManager], which moves it to the main thread.
 * Parameters are nullable because the page may pass `undefined` or `null`.
 */
class BikeBridge(private val ble: BleManager) {

    @JavascriptInterface
    fun scan() {
        ble.scan()
    }

    @JavascriptInterface
    fun stopScan() {
        ble.stopScan()
    }

    @JavascriptInterface
    fun connect(deviceId: String?) {
        ble.connect(deviceId.orEmpty())
    }

    @JavascriptInterface
    fun disconnect() {
        ble.disconnect()
    }

    /** JSON: {"state": "...", "deviceId": "...", "deviceName": "..."} */
    @JavascriptInterface
    fun getState(): String = ble.stateJson()

    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    companion object {
        const val NAME = "BikeBridge"
    }
}
