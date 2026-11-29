package io.github.qwsae10.pedaltheworld

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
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
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.StorageController
import org.mozilla.geckoview.WebExtension
import org.mozilla.geckoview.WebRequestError
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

/**
 * One full-screen page showing the game, plus the Bluetooth bridge.
 *
 * The page runs in GeckoView (the Firefox engine, carried inside the app)
 * because the bike's built-in WebView is Chrome 77 with no way to update it,
 * and neither the game nor Google Maps runs on that.
 *
 * GeckoView has no addJavascriptInterface. The page gets window.BikeBridge
 * from a tiny built-in extension (assets/bridge), which passes messages to
 * and from this activity over a port.
 */
class MainActivity : ComponentActivity() {

    private lateinit var geckoView: GeckoView
    private lateinit var session: GeckoSession
    private lateinit var errorView: TextView
    private lateinit var ble: BleManager
    private val main = Handler(Looper.getMainLooper())

    /** The page's end of the bridge; null until the page has loaded its content script. */
    private var port: WebExtension.Port? = null
    private var currentUrl: String = ""
    private var lastBackPress = 0L
    private var nextReplyId = 1
    private val pendingBack = HashMap<Int, Runnable>()

    /**
     * The page to show. Debug builds can be pointed somewhere else when started,
     * for trying changes on the bike before publishing them:
     *   adb shell am start -n io.github.qwsae10.pedaltheworld/.MainActivity --es url http://localhost:8080/
     */
    private val gameUrl: String by lazy {
        val override = if (BuildConfig.DEBUG) intent?.getStringExtra("url") else null
        if (override.isNullOrEmpty()) BuildConfig.GAME_URL else override
    }
    private val gameUri: Uri by lazy { Uri.parse(gameUrl) }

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
        // The page sits above the tablet's Back/Home bar, which stays on screen:
        // it is the rider's way out to the bike's own workout apps.
        WindowCompat.setDecorFitsSystemWindows(window, true)

        geckoView = GeckoView(this)
        geckoView.coverUntilFirstPaint(getColor(R.color.background))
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
            setPadding(0, 0, 0, softKeysInsetPx())
            addView(geckoView, FrameLayout.LayoutParams(MATCH, MATCH))
            addView(errorView, FrameLayout.LayoutParams(MATCH, MATCH))
        }
        setContentView(root)

        ble = BleManager(
            context = applicationContext,
            emit = ::sendToPage,
            requestPermissions = ::askPermissions,
            isTrustedCaller = ::isGamePageShowing,
        )

        val runtime = runtime(this)
        session = GeckoSession()
        session.navigationDelegate = navigation
        session.contentDelegate = content
        session.progressDelegate = progress
        session.permissionDelegate = permissions
        session.open(runtime)
        geckoView.setSession(session)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = onBack()
        })

        // The page must not load before the bridge extension is in place, or it
        // would start without window.BikeBridge.
        runtime.webExtensionController
            .ensureBuiltIn(BRIDGE_URL, BRIDGE_ID)
            .accept(
                { extension ->
                    if (extension != null) {
                        session.webExtensionController.setMessageDelegate(extension, bridge, NATIVE_APP)
                    }
                    loadGameCheckingVersion()
                },
                { error ->
                    Log.e(TAG, "Bridge extension failed to install: $error")
                    loadGameCheckingVersion()
                },
            )
    }

    /**
     * The MYX bike's screen has no Back or Home buttons of its own, so it runs
     * the "Virtual SoftKeys" app, which draws a 48dp bar over the bottom of
     * every app. Android does not count that bar as part of the screen edge,
     * so the page would sit underneath it. Leave room for it when it is installed.
     */
    private fun softKeysInsetPx(): Int = try {
        packageManager.getPackageInfo(SOFT_KEYS_PACKAGE, 0)
        (SOFT_KEYS_HEIGHT_DP * resources.displayMetrics.density).toInt()
    } catch (e: Exception) {
        0
    }

    // ---------------------------------------------------------------- updates

    /**
     * The game updates itself by being re-published on its website. Before
     * showing it, ask the site which version is current; if that differs from
     * the one this tablet last loaded, drop the web cache first so a cold start
     * never shows a mix of old and new files. With no network, just load.
     */
    private fun loadGameCheckingVersion() {
        Thread {
            val published = try {
                val url = URL(gameUrl + "version.json?t=" + System.currentTimeMillis())
                val conn = url.openConnection() as HttpURLConnection
                conn.connectTimeout = 4000
                conn.readTimeout = 4000
                conn.useCaches = false
                try {
                    if (conn.responseCode == 200) {
                        JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).optString("version")
                    } else {
                        ""
                    }
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                Log.w(TAG, "Could not read the published version: $e")
                ""
            }
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                val prefs = getSharedPreferences("game", MODE_PRIVATE)
                val load = Runnable {
                    if (!isDestroyed) {
                        errorView.visibility = View.GONE
                        session.loadUri(gameUrl)
                    }
                }
                // A page given on the command line is being worked on: never trust the cache for it.
                val developing = gameUrl != BuildConfig.GAME_URL
                if (developing || (published.isNotEmpty() && published != prefs.getString("version", ""))) {
                    Log.i(TAG, "New game version $published: clearing the web cache")
                    prefs.edit().putString("version", published).apply()
                    runtime(this).storageController
                        .clearData(StorageController.ClearFlags.ALL_CACHES)
                        .accept({ load.run() }, { load.run() })
                } else {
                    load.run()
                }
            }
        }.start()
    }

    // ---------------------------------------------------------------- lifecycle

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        session.setActive(true)
        ble.onResume()
    }

    override fun onPause() {
        ble.onPause()
        session.setActive(false)
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onDestroy() {
        ble.destroy()
        main.removeCallbacksAndMessages(null)
        port = null
        geckoView.releaseSession()
        session.close()
        super.onDestroy()
    }

    private fun hideSystemBars() {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.statusBars())
    }

    // ---------------------------------------------------------------- bridge

    /** Messages from the page's content script (assets/bridge/content.js). */
    private val bridge = object : WebExtension.MessageDelegate {
        override fun onConnect(newPort: WebExtension.Port) {
            // Only the game's own top-level page may drive Bluetooth.
            val from = newPort.sender.url
            if (!newPort.sender.isTopLevel || !isGameOrigin(Uri.parse(from))) {
                Log.w(TAG, "Bridge refused for $from")
                newPort.disconnect()
                return
            }
            port = newPort
            newPort.setDelegate(object : WebExtension.PortDelegate {
                override fun onPortMessage(message: Any, port: WebExtension.Port) {
                    if (message is JSONObject) onPageMessage(message)
                }

                override fun onDisconnect(port: WebExtension.Port) {
                    if (this@MainActivity.port === port) this@MainActivity.port = null
                }
            })
            // Give the page its starting state, so getState() and version() answer at once.
            newPort.postMessage(
                JSONObject().put("type", "hello").put("state", ble.stateJson()).put("version", BuildConfig.VERSION_NAME),
            )
        }
    }

    private fun onPageMessage(m: JSONObject) {
        when (m.optString("type")) {
            "scan" -> ble.scan()
            "stopScan" -> ble.stopScan()
            "connect" -> ble.connect(m.optString("deviceId"))
            "disconnect" -> ble.disconnect()
            "refresh" -> reloadFresh()
            "reply" -> {
                val waiting = pendingBack.remove(m.optInt("replyId")) ?: return
                main.removeCallbacks(waiting)
                if (!m.optBoolean("handled")) fallbackBack()
            }
        }
    }

    /**
     * Delivers one event to window.onBikeBridge(jsonString). Main thread only.
     * Every message also carries the current state, which the content script
     * keeps for the page's getState().
     */
    private fun sendToPage(event: JSONObject) {
        if (isDestroyed) return
        port?.postMessage(
            JSONObject().put("type", "event").put("json", event.toString()).put("state", ble.stateJson()),
        )
    }

    /** Asked for by the page when it sees a newer version published. */
    private fun reloadFresh() {
        if (isDestroyed) return
        Log.i(TAG, "The page asked for a fresh load")
        runtime(this).storageController
            .clearData(StorageController.ClearFlags.ALL_CACHES)
            .accept({ loadGameCheckingVersion() }, { loadGameCheckingVersion() })
    }

    private fun askPermissions(permissions: Array<String>, then: (Boolean) -> Unit) {
        if (permissionCallback != null) return // a request is already on screen
        permissionCallback = then
        permissionLauncher.launch(permissions)
    }

    /** True when the top-level page is the game's own origin. Main thread only. */
    private fun isGamePageShowing(): Boolean = currentUrl.isNotEmpty() && isGameOrigin(Uri.parse(currentUrl))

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
     * means the page handled it (it pauses a ride, or goes back to its menu).
     * Otherwise leave the app, but only on a second press within two seconds.
     */
    private fun onBack() {
        val p = port
        if (p == null || errorView.visibility == View.VISIBLE || !isGamePageShowing()) {
            fallbackBack()
            return
        }
        val id = nextReplyId++
        val giveUp = Runnable { if (pendingBack.remove(id) != null) fallbackBack() }
        pendingBack[id] = giveUp
        main.postDelayed(giveUp, BACK_REPLY_TIMEOUT_MS)
        p.postMessage(
            JSONObject().put("type", "event").put("json", JSONObject().put("type", "back").toString()).put("replyId", id),
        )
    }

    private fun fallbackBack() {
        if (isDestroyed) return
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
        errorView.visibility = View.GONE
        loadGameCheckingVersion()
    }

    /** The game's origin and Google's map domains load here; anything else opens in the browser. */
    private fun allowedHere(uri: Uri): Boolean =
        when (uri.scheme?.lowercase(Locale.ROOT)) {
            "http", "https" -> isGameOrigin(uri) || isGoogleMapsUri(uri)
            "about", "data", "blob", "resource", "moz-extension" -> true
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

    private val navigation = object : GeckoSession.NavigationDelegate {
        /** Top-level navigations only; images, scripts and frames are not asked about. */
        override fun onLoadRequest(
            session: GeckoSession,
            request: GeckoSession.NavigationDelegate.LoadRequest,
        ): GeckoResult<AllowOrDeny>? {
            val uri = Uri.parse(request.uri)
            if (allowedHere(uri)) return GeckoResult.fromValue(AllowOrDeny.ALLOW)
            openExternally(uri)
            return GeckoResult.fromValue(AllowOrDeny.DENY)
        }

        override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
            Log.w(TAG, "Page failed to load: $uri (${error.category}/${error.code})")
            errorView.visibility = View.VISIBLE
            return null
        }
    }

    private val progress = object : GeckoSession.ProgressDelegate {
        override fun onPageStart(session: GeckoSession, url: String) {
            currentUrl = url
            port = null // the old page's port is gone; the new page connects its own
        }
    }

    private val content = object : GeckoSession.ContentDelegate {
        /** The page's process died. Start the screen again rather than sit on a dead page. */
        override fun onCrash(session: GeckoSession) {
            Log.w(TAG, "The page's process crashed; restarting the screen")
            recreate()
        }

        override fun onKill(session: GeckoSession) {
            Log.w(TAG, "The page's process was killed; restarting the screen")
            recreate()
        }
    }

    private val permissions = object : GeckoSession.PermissionDelegate {
        /** The game plays sound and music by itself; allow that and nothing else. */
        override fun onContentPermissionRequest(
            session: GeckoSession,
            perm: GeckoSession.PermissionDelegate.ContentPermission,
        ): GeckoResult<Int>? {
            val allow = perm.permission == GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_AUDIBLE ||
                perm.permission == GeckoSession.PermissionDelegate.PERMISSION_AUTOPLAY_INAUDIBLE
            return GeckoResult.fromValue(
                if (allow) {
                    GeckoSession.PermissionDelegate.ContentPermission.VALUE_ALLOW
                } else {
                    GeckoSession.PermissionDelegate.ContentPermission.VALUE_DENY
                },
            )
        }
    }

    companion object {
        private const val TAG = "MainActivity"
        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private const val BACK_EXIT_WINDOW_MS = 2_000L
        private const val BACK_REPLY_TIMEOUT_MS = 500L
        private const val BRIDGE_URL = "resource://android/assets/bridge/"
        private const val BRIDGE_ID = "bridge@pedaltheworld.example"
        private const val NATIVE_APP = "browser"
        private const val SOFT_KEYS_PACKAGE = "tw.com.daxia.virtualsoftkeys"
        private const val SOFT_KEYS_HEIGHT_DP = 48

        /** One engine per process: it outlives the activity, which Android may recreate. */
        private var sharedRuntime: GeckoRuntime? = null

        private fun runtime(activity: MainActivity): GeckoRuntime {
            sharedRuntime?.let { return it }
            val settings = GeckoRuntimeSettings.Builder()
                .remoteDebuggingEnabled(BuildConfig.DEBUG)
                .consoleOutput(true) // page console messages go to logcat
                .aboutConfigEnabled(false)
                .build()
            return GeckoRuntime.create(activity.applicationContext, settings).also { sharedRuntime = it }
        }
    }
}
