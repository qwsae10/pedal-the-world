package io.github.qwsae10.pedaltheworld

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject
import java.util.Locale

/**
 * One full-screen WebView showing the game, plus the Bluetooth bridge.
 * Rotation and resizing do not recreate the activity (see configChanges in
 * the manifest), so the running game is kept.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var errorView: TextView
    private lateinit var ble: BleManager

    /** False once the WebView's renderer has died; only destroy() is safe then. */
    private var webViewUsable = true
    private var lastBackPress = 0L

    private val gameUri: Uri = Uri.parse(BuildConfig.GAME_URL)

    private var permissionCallback: ((Boolean) -> Unit)? = null
    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val callback = permissionCallback
            permissionCallback = null
            callback?.invoke(results.isNotEmpty() && results.values.all { it })
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        webView = WebView(this)
        errorView = TextView(this).apply {
            text = getString(R.string.no_connection)
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.accent))
            setBackgroundColor(getColor(R.color.background))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 32f)
            visibility = View.GONE
            setOnClickListener { retryLoad() }
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.background))
            addView(webView, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(errorView, FrameLayout.LayoutParams(MATCH, MATCH))
        }
        setContentView(root)

        configureWebView()

        ble = BleManager(
            context = applicationContext,
            emit = ::sendToPage,
            requestPermissions = ::askPermissions,
            isTrustedCaller = ::isGamePageShowing,
        )
        webView.addJavascriptInterface(BikeBridge(ble), BikeBridge.NAME)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = onBack()
        })

        webView.loadUrl(BuildConfig.GAME_URL)
    }

    private fun configureWebView() {
        webView.setBackgroundColor(getColor(R.color.background))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // the game saves to localStorage
            mediaPlaybackRequiresUserGesture = false // the game plays sound
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
        }
        webView.webViewClient = GameWebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) {
                    Log.d(TAG_WEB, "${message.message()} (${message.sourceId()}:${message.lineNumber()})")
                }
                return super.onConsoleMessage(message)
            }
        }
    }

    // ---------------------------------------------------------------- lifecycle

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        if (webViewUsable) {
            webView.onResume()
            webView.resumeTimers()
        }
        ble.onResume()
    }

    override fun onPause() {
        ble.onPause()
        if (webViewUsable) {
            webView.onPause()
            webView.pauseTimers()
        }
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onDestroy() {
        ble.destroy()
        (webView.parent as? ViewGroup)?.removeView(webView)
        if (webViewUsable) {
            webView.stopLoading()
            webView.removeJavascriptInterface(BikeBridge.NAME)
        }
        webView.destroy()
        super.onDestroy()
    }

    private fun hideSystemBars() {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    // ---------------------------------------------------------------- bridge plumbing

    /** Delivers one event to window.onBikeBridge(jsonString). Main thread only. */
    private fun sendToPage(event: JSONObject) {
        if (isDestroyed || !webViewUsable || !isGamePageShowing()) return
        val arg = JSONObject.quote(event.toString())
        webView.evaluateJavascript(
            "(function(m){if(typeof window.onBikeBridge==='function'){window.onBikeBridge(m);}})($arg);",
            null,
        )
    }

    private fun askPermissions(permissions: Array<String>, then: (Boolean) -> Unit) {
        if (permissionCallback != null) return // a request is already on screen
        permissionCallback = then
        permissionLauncher.launch(permissions)
    }

    /** True when the top-level page is the game's own origin. Main thread only. */
    private fun isGamePageShowing(): Boolean {
        if (!webViewUsable) return false
        val url = webView.url ?: return false
        return isGameOrigin(Uri.parse(url))
    }

    private fun isGameOrigin(uri: Uri): Boolean =
        uri.scheme.equals(gameUri.scheme, ignoreCase = true) &&
            uri.host.equals(gameUri.host, ignoreCase = true) &&
            effectivePort(uri) == effectivePort(gameUri)

    private fun effectivePort(uri: Uri): Int = when {
        uri.port != -1 -> uri.port
        uri.scheme.equals("https", ignoreCase = true) -> 443
        else -> 80
    }

    // ---------------------------------------------------------------- back button

    /**
     * Asks the page first: window.onBikeBridge('{"type":"back"}') returning true
     * means the page handled it. Otherwise go back in history, and leave the app
     * only on a second press within two seconds.
     */
    private fun onBack() {
        if (!webViewUsable || errorView.visibility == View.VISIBLE || !isGamePageShowing()) {
            fallbackBack()
            return
        }
        val arg = JSONObject.quote(JSONObject().put("type", "back").toString())
        val js = "(function(m){try{if(typeof window.onBikeBridge==='function'){" +
            "return window.onBikeBridge(m)===true;}}catch(e){}return false;})($arg);"
        webView.evaluateJavascript(js) { result ->
            if (!isDestroyed && result != "true") fallbackBack()
        }
    }

    private fun fallbackBack() {
        if (webViewUsable && errorView.visibility != View.VISIBLE && webView.canGoBack()) {
            webView.goBack()
            return
        }
        val now = SystemClock.elapsedRealtime()
        if (now - lastBackPress < BACK_EXIT_WINDOW_MS) {
            finish()
        } else {
            lastBackPress = now
            Toast.makeText(this, R.string.press_back_again, Toast.LENGTH_SHORT).show()
        }
    }

    // ---------------------------------------------------------------- page loading

    private fun retryLoad() {
        if (!webViewUsable) {
            recreate()
            return
        }
        errorView.visibility = View.GONE
        webView.loadUrl(BuildConfig.GAME_URL)
    }

    private fun showError() {
        errorView.visibility = View.VISIBLE
    }

    /** The game's origin and Google's map domains load here; anything else opens in the browser. */
    private fun allowedInWebView(uri: Uri): Boolean =
        when (uri.scheme?.lowercase(Locale.ROOT)) {
            "http", "https" -> isGameOrigin(uri) || isGoogleMapsUri(uri)
            "about", "data", "blob", "javascript" -> true
            else -> false
        }

    private fun isGoogleMapsUri(uri: Uri): Boolean {
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host == "maps.google.com") return true
        if (host.endsWith(".googleapis.com") || host.endsWith(".gstatic.com")) return true
        if (host == "www.google.com" || host == "google.com") {
            return uri.path.orEmpty().startsWith("/maps")
        }
        return false
    }

    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            Log.w(TAG, "No app to open $uri")
        }
    }

    private inner class GameWebViewClient : WebViewClient() {

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            // Only top-level navigations are policed; subresources and frames load normally.
            if (!request.isForMainFrame) return false
            val uri = request.url
            if (allowedInWebView(uri)) return false
            openExternally(uri)
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            super.onReceivedError(view, request, error)
            if (request.isForMainFrame) {
                Log.w(TAG, "Main page failed: ${error.errorCode} ${error.description}")
                showError()
            }
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: WebResourceResponse,
        ) {
            super.onReceivedHttpError(view, request, errorResponse)
            if (request.isForMainFrame && errorResponse.statusCode >= 500) {
                Log.w(TAG, "Main page HTTP ${errorResponse.statusCode}")
                showError()
            }
        }

        /** A crashed or killed renderer would otherwise take the whole app down. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.w(TAG, "WebView renderer gone (crashed=${detail.didCrash()}), recreating")
            if (view === webView) {
                webViewUsable = false
                recreate()
            }
            return true
        }
    }

    companion object {
        private const val TAG = "MainActivity"
        private const val TAG_WEB = "PedalWeb"
        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private const val BACK_EXIT_WINDOW_MS = 2_000L
    }
}
