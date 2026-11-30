package io.github.qwsae10.pedaltheworld

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.UUID

/**
 * Finds a bike sensor (Cycling Speed and Cadence or Fitness Machine service),
 * connects to it and forwards every notification to the page as raw hex.
 * It never parses sensor data: that is done by the web code.
 *
 * Threading: the public methods may be called from any thread (the JavaScript
 * bridge calls them from a WebView thread). Everything else, including all
 * Bluetooth callbacks, runs on the main thread, so the fields need no locking.
 * [emit] is always called on the main thread.
 *
 * Permission checks are done by hand (see [withPermissions]), so lint's
 * MissingPermission check is suppressed for the class.
 */
@SuppressLint("MissingPermission")
class BleManager(
    private val context: Context,
    private val emit: (JSONObject) -> Unit,
    private val requestPermissions: (Array<String>, (Boolean) -> Unit) -> Unit,
    private val isTrustedCaller: () -> Boolean,
) {
    private enum class Link { IDLE, CONNECTING, CONNECTED }

    private val main = Handler(Looper.getMainLooper())
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val adapter: BluetoothAdapter? =
        (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    private var resumed = false
    private var scanning = false
    private var gatt: BluetoothGatt? = null
    private var link = Link.IDLE
    private var targetId: String? = prefs.getString(KEY_ID, null)
    private var targetName: String = prefs.getString(KEY_NAME, null).orEmpty()
    private var lastError: String? = null
    private var lastState = ""
    private var lastMessage = ""
    private val pendingCccdWrites = ArrayDeque<Pair<BluetoothGattDescriptor, ByteArray>>()
    private val lastReported = HashMap<String, Long>()
    private val seenNames = HashMap<String, String>()

    @Volatile
    private var stateSnapshot: String = stateObject("idle").toString()

    private var receiverRegistered = false
    private val bluetoothStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, intent: Intent?) {
            when (intent?.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)) {
                BluetoothAdapter.STATE_OFF -> onBluetoothOff()
                BluetoothAdapter.STATE_ON -> onBluetoothOn()
            }
        }
    }

    init {
        // ACTION_STATE_CHANGED is a protected broadcast that only the system can
        // send, so EXPORTED is safe. (On Android 12L and lower, ContextCompat's
        // NOT_EXPORTED mode would require the Bluetooth process to hold an
        // app-private permission, and the broadcast would never arrive.)
        ContextCompat.registerReceiver(
            context,
            bluetoothStateReceiver,
            IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED),
            ContextCompat.RECEIVER_EXPORTED,
        )
        receiverRegistered = true
    }

    // ---------------------------------------------------------------- bridge API (any thread)

    fun scan() {
        main.post {
            if (isTrustedCaller()) withPermissions(scanPermissions()) { startScanNow() }
        }
    }

    fun stopScan() {
        main.post {
            if (isTrustedCaller()) {
                stopScanNow()
                publish()
            }
        }
    }

    fun connect(deviceId: String) {
        main.post {
            if (!isTrustedCaller()) return@post
            val id = deviceId.trim().uppercase(Locale.ROOT)
            if (!BluetoothAdapter.checkBluetoothAddress(id)) {
                fail("That sensor id is not a valid Bluetooth address.")
                return@post
            }
            withPermissions(connectPermissions()) { startConnecting(id) }
        }
    }

    fun disconnect() {
        main.post {
            if (!isTrustedCaller()) return@post
            // An explicit disconnect also forgets the sensor, so it is not
            // reconnected automatically next time.
            targetId = null
            targetName = ""
            main.removeCallbacks(retryConnect)
            closeGatt()
            prefs.edit().remove(KEY_ID).remove(KEY_NAME).apply()
            lastError = null
            publish()
        }
    }

    fun stateJson(): String = stateSnapshot

    // ---------------------------------------------------------------- activity lifecycle (main thread)

    fun onResume() {
        resumed = true
        if (targetId != null && gatt == null && hasAll(connectPermissions())) attemptConnect()
    }

    fun onPause() {
        resumed = false
        main.removeCallbacks(retryConnect)
    }

    fun destroy() {
        resumed = false
        stopScanNow()
        closeGatt()
        main.removeCallbacksAndMessages(null)
        if (receiverRegistered) {
            try {
                context.unregisterReceiver(bluetoothStateReceiver)
            } catch (e: IllegalArgumentException) {
                Log.w(TAG, "Receiver was not registered", e)
            }
            receiverRegistered = false
        }
    }

    // ---------------------------------------------------------------- permissions

    private fun scanPermissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }

    private fun connectPermissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            emptyArray() // BLUETOOTH is a normal permission, granted at install.
        }

    private fun hasAll(perms: Array<String>): Boolean = perms.all {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }

    private fun withPermissions(perms: Array<String>, then: () -> Unit) {
        val missing = perms.filter {
            ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            then()
            return
        }
        requestPermissions(missing.toTypedArray()) { granted ->
            if (granted) then() else fail(MSG_PERMISSION)
        }
    }

    // ---------------------------------------------------------------- scanning

    private fun startScanNow() {
        val a = adapter
        if (a == null || !context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
            fail(MSG_NO_BLE)
            return
        }
        if (!a.isEnabled) {
            fail(MSG_BT_OFF)
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && !locationServicesOn()) {
            fail(MSG_LOCATION_OFF)
            return
        }
        if (scanning) {
            publish()
            return
        }
        val scanner = a.bluetoothLeScanner
        if (scanner == null) {
            fail(MSG_BT_OFF)
            return
        }
        // No filter: some bike sensors do not list their services in what they
        // broadcast, so a filtered scan would never see them. Sorting out which
        // devices to show happens in onDeviceFound.
        val filters: List<ScanFilter>? = null
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()
        try {
            scanner.startScan(filters, settings, scanCallback)
        } catch (e: SecurityException) {
            fail(MSG_PERMISSION)
            return
        } catch (e: IllegalStateException) {
            fail(MSG_BT_OFF)
            return
        }
        scanning = true
        lastError = null
        lastReported.clear()
        main.removeCallbacks(scanTimeout)
        main.postDelayed(scanTimeout, SCAN_TIMEOUT_MS)
        publish()
    }

    private fun stopScanNow() {
        main.removeCallbacks(scanTimeout)
        if (!scanning) return
        scanning = false
        try {
            val a = adapter
            if (a != null && a.isEnabled) a.bluetoothLeScanner?.stopScan(scanCallback)
        } catch (e: Exception) {
            Log.w(TAG, "stopScan failed", e)
        }
    }

    private val scanTimeout = Runnable {
        stopScanNow()
        publish()
    }

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult?) {
            if (result != null) main.post { onDeviceFound(result) }
        }

        override fun onScanFailed(errorCode: Int) {
            main.post {
                scanning = false
                main.removeCallbacks(scanTimeout)
                fail("Could not start looking for sensors (error $errorCode). Try again.")
            }
        }
    }

    private fun onDeviceFound(result: ScanResult) {
        if (!scanning) return
        val device = result.device ?: return
        val id = device.address ?: return
        val now = SystemClock.elapsedRealtime()
        val previous = lastReported[id]
        if (previous != null && now - previous < DEVICE_REPORT_INTERVAL_MS) return
        lastReported[id] = now

        val record = result.scanRecord
        val name = record?.deviceName ?: safeName(device) ?: seenNames[id].orEmpty()
        if (name.isNotEmpty()) seenNames[id] = name

        val uuids = record?.serviceUuids?.map { it.uuid }.orEmpty()
        val services = JSONArray()
        if (CSC_SERVICE in uuids) services.put("csc")
        if (FTMS_SERVICE in uuids) services.put("ftms")
        if (POWER_SERVICE in uuids) services.put("power")
        // Everything nearby goes to the log, for working out what a new bike calls itself.
        Log.i(TAG_SCAN, "$id name='$name' rssi=${result.rssi} services=$uuids")
        // The page is only shown likely bike sensors, not every phone and TV in the house.
        val looksLikeBike = services.length() > 0 || BIKE_NAME.containsMatchIn(name)
        if (!looksLikeBike) return

        emit(
            JSONObject()
                .put("type", "device")
                .put("id", id)
                .put("name", name)
                .put("rssi", result.rssi)
                .put("services", services)
        )
    }

    // ---------------------------------------------------------------- connecting

    private fun startConnecting(id: String) {
        stopScanNow()
        main.removeCallbacks(retryConnect)
        closeGatt()
        targetName = seenNames[id] ?: if (id == prefs.getString(KEY_ID, null)) {
            prefs.getString(KEY_NAME, null).orEmpty()
        } else {
            ""
        }
        targetId = id
        lastError = null
        attemptConnect()
    }

    private fun attemptConnect() {
        val id = targetId ?: return
        main.removeCallbacks(retryConnect)
        if (gatt != null) return
        val a = adapter
        if (a == null) {
            targetId = null
            fail(MSG_NO_BLE)
            return
        }
        if (!a.isEnabled) {
            lastError = MSG_BT_OFF
            publish()
            scheduleRetry()
            return
        }
        if (!hasAll(connectPermissions())) {
            fail(MSG_PERMISSION)
            return
        }
        val device = try {
            a.getRemoteDevice(id)
        } catch (e: IllegalArgumentException) {
            targetId = null
            fail("That sensor id is not a valid Bluetooth address.")
            return
        }
        if (targetName.isEmpty()) targetName = safeName(device).orEmpty()

        link = Link.CONNECTING
        publish()
        val g = try {
            device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
        } catch (e: SecurityException) {
            null
        }
        if (g == null) {
            link = Link.IDLE
            lastError = "Could not start a Bluetooth connection. Trying again."
            publish()
            scheduleRetry()
            return
        }
        gatt = g
        main.removeCallbacks(connectTimeout)
        main.postDelayed(connectTimeout, CONNECT_TIMEOUT_MS)
    }

    private val retryConnect = Runnable {
        if (resumed && targetId != null && gatt == null) attemptConnect()
    }

    private fun scheduleRetry() {
        main.removeCallbacks(retryConnect)
        if (resumed && targetId != null) main.postDelayed(retryConnect, RETRY_INTERVAL_MS)
    }

    private val connectTimeout = Runnable {
        if (link == Link.CONNECTING) onLinkLost()
    }

    /** Connection failed or dropped: tidy up and, if a sensor is still wanted, retry. */
    private fun onLinkLost() {
        val wasConnected = link == Link.CONNECTED
        closeGatt()
        if (targetId != null) {
            lastError = if (wasConnected) {
                "Lost the connection to the sensor. Reconnecting."
            } else {
                "Could not connect to the sensor. Trying again."
            }
            scheduleRetry()
        }
        publish()
    }

    private fun closeGatt() {
        main.removeCallbacks(connectTimeout)
        pendingCccdWrites.clear()
        gatt?.let { g ->
            try {
                g.disconnect()
            } catch (e: Exception) {
                Log.w(TAG, "disconnect failed", e)
            }
            try {
                g.close()
            } catch (e: Exception) {
                Log.w(TAG, "close failed", e)
            }
        }
        gatt = null
        link = Link.IDLE
    }

    private val gattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt?, status: Int, newState: Int) {
            main.post { handleConnectionChange(g, status, newState) }
        }

        override fun onServicesDiscovered(g: BluetoothGatt?, status: Int) {
            main.post { handleServicesDiscovered(g, status) }
        }

        override fun onDescriptorWrite(g: BluetoothGatt?, descriptor: BluetoothGattDescriptor?, status: Int) {
            main.post { handleDescriptorWritten(g, status) }
        }

        // Android 13 (API 33) and higher.
        override fun onCharacteristicChanged(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
        ) {
            forward(g, characteristic.uuid, value)
        }

        // Android 12L (API 32) and lower. On newer versions the method above is used.
        @Deprecated("Replaced by the three-argument version on API 33")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(g: BluetoothGatt?, characteristic: BluetoothGattCharacteristic?) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return
            if (g == null || characteristic == null) return
            val value = characteristic.value ?: return
            // Copy now: the stack may reuse the characteristic's buffer.
            forward(g, characteristic.uuid, value.copyOf())
        }
    }

    private fun handleConnectionChange(g: BluetoothGatt?, status: Int, newState: Int) {
        if (g == null) return
        if (g !== gatt) {
            // A callback from an old connection: make sure it is closed.
            try {
                g.close()
            } catch (e: Exception) {
                Log.w(TAG, "close of stale gatt failed", e)
            }
            return
        }
        if (status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED) {
            // A short pause before discovery helps some older Bluetooth stacks.
            main.postDelayed({
                if (gatt === g && !g.discoverServices()) onLinkLost()
            }, DISCOVERY_DELAY_MS)
            return
        }
        if (newState == BluetoothProfile.STATE_DISCONNECTED || status != BluetoothGatt.GATT_SUCCESS) {
            onLinkLost()
        }
    }

    private fun handleServicesDiscovered(g: BluetoothGatt?, status: Int) {
        if (g == null || g !== gatt) return
        if (status != BluetoothGatt.GATT_SUCCESS) {
            onLinkLost()
            return
        }
        pendingCccdWrites.clear()
        var found = false
        g.getService(CSC_SERVICE)?.getCharacteristic(CSC_MEASUREMENT)?.let {
            if (enableNotifications(g, it)) found = true
        }
        g.getService(FTMS_SERVICE)?.getCharacteristic(INDOOR_BIKE_DATA)?.let {
            if (enableNotifications(g, it)) found = true
        }
        // The MYX bike's own sensor is a Cycling Power sensor: its measurements
        // carry the wheel and crank counts the game works speed out from.
        g.getService(POWER_SERVICE)?.getCharacteristic(POWER_MEASUREMENT)?.let {
            if (enableNotifications(g, it)) found = true
        }
        // What this sensor offers, for working out a bike we have not met before.
        for (service in g.services) {
            Log.i(TAG_SCAN, "service ${service.uuid}: " + service.characteristics.joinToString { "${it.uuid}(${it.properties})" })
        }
        if (!found) {
            // Not a usable sensor: forget it and do not retry.
            if (targetId == prefs.getString(KEY_ID, null)) {
                prefs.edit().remove(KEY_ID).remove(KEY_NAME).apply()
            }
            targetId = null
            targetName = ""
            closeGatt()
            fail("This device does not send cadence or bike data.")
            return
        }
        writeNextDescriptor(g)
    }

    /** Turns on local notifications and queues the CCCD write. */
    private fun enableNotifications(g: BluetoothGatt, c: BluetoothGattCharacteristic): Boolean {
        val notify = (c.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0
        val indicate = (c.properties and BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0
        if (!notify && !indicate) return false
        if (!g.setCharacteristicNotification(c, true)) return false
        val cccd = c.getDescriptor(CCCD) ?: return true
        val value = if (notify) {
            BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        } else {
            BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
        }
        pendingCccdWrites.addLast(cccd to value)
        return true
    }

    /** Only one GATT operation may run at a time, so descriptor writes are chained. */
    private fun writeNextDescriptor(g: BluetoothGatt) {
        val next = pendingCccdWrites.removeFirstOrNull()
        if (next == null) {
            onSubscribed()
            return
        }
        if (!writeDescriptorCompat(g, next.first, next.second)) {
            Log.w(TAG, "CCCD write for ${next.first.characteristic?.uuid} was not started")
            writeNextDescriptor(g)
        }
    }

    @Suppress("DEPRECATION")
    private fun writeDescriptorCompat(g: BluetoothGatt, d: BluetoothGattDescriptor, value: ByteArray): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeDescriptor(d, value) == BluetoothStatusCodes.SUCCESS
        } else {
            d.value = value
            g.writeDescriptor(d)
        }

    private fun handleDescriptorWritten(g: BluetoothGatt?, status: Int) {
        if (g == null || g !== gatt) return
        if (status != BluetoothGatt.GATT_SUCCESS) Log.w(TAG, "CCCD write failed, status $status")
        writeNextDescriptor(g)
    }

    private fun onSubscribed() {
        main.removeCallbacks(connectTimeout)
        link = Link.CONNECTED
        lastError = null
        prefs.edit().putString(KEY_ID, targetId).putString(KEY_NAME, targetName).apply()
        publish()
    }

    /** Called on a Binder thread: encode immediately, then hand over to the main thread. */
    private fun forward(g: BluetoothGatt, uuid: UUID, value: ByteArray) {
        val kind = when (uuid) {
            CSC_MEASUREMENT -> "csc"
            INDOOR_BIKE_DATA -> "ftms"
            POWER_MEASUREMENT -> "power"
            else -> return
        }
        val hex = toHex(value)
        main.post {
            if (g !== gatt) return@post
            emit(JSONObject().put("type", "data").put("kind", kind).put("hex", hex))
        }
    }

    // ---------------------------------------------------------------- Bluetooth on/off

    private fun onBluetoothOff() {
        val hadSomething = scanning || gatt != null || targetId != null
        // The stack stops scans itself; just forget ours without calling stopScan.
        main.removeCallbacks(scanTimeout)
        scanning = false
        closeGatt()
        if (hadSomething) {
            lastError = MSG_BT_OFF
            publish()
        }
        scheduleRetry()
    }

    private fun onBluetoothOn() {
        if (lastError == MSG_BT_OFF) lastError = null
        publish()
        if (resumed && targetId != null && gatt == null && hasAll(connectPermissions())) attemptConnect()
    }

    // ---------------------------------------------------------------- state reporting

    private fun currentState(): String = when {
        link == Link.CONNECTED -> "connected"
        link == Link.CONNECTING -> "connecting"
        scanning -> "scanning"
        lastError != null -> "error"
        else -> "idle"
    }

    private fun stateObject(state: String): JSONObject =
        JSONObject()
            .put("state", state)
            .put("deviceId", targetId.orEmpty())
            .put("deviceName", if (targetId != null) targetName else "")

    /** Sends a state event if the state (or error message) changed. */
    private fun publish() {
        val state = currentState()
        stateSnapshot = stateObject(state).toString()
        val message = if (state == "error") lastError.orEmpty() else ""
        if (state == lastState && message == lastMessage) return
        lastState = state
        lastMessage = message
        emit(JSONObject().put("type", "state").put("state", state).put("message", message))
    }

    /**
     * Reports an error. The page always gets an "error" event, even when a live
     * connection keeps the overall state at "connected"; [publish] then follows
     * with the steady state if that differs.
     */
    private fun fail(message: String) {
        lastError = message
        lastState = "error"
        lastMessage = message
        emit(JSONObject().put("type", "state").put("state", "error").put("message", message))
        publish()
    }

    private fun safeName(device: BluetoothDevice): String? =
        try {
            device.name
        } catch (e: SecurityException) {
            null
        }

    private fun locationServicesOn(): Boolean {
        val lm = context.getSystemService(LocationManager::class.java) ?: return true
        return LocationManagerCompat.isLocationEnabled(lm)
    }

    companion object {
        private const val TAG = "BleManager"
        private const val TAG_SCAN = "BleScan"
        private val BIKE_NAME = Regex("bike|myx|bodi|cadence|speed|sensor|snsr|csc|ftms|spin|cycle", RegexOption.IGNORE_CASE)
        private const val PREFS = "bike_bridge"
        private const val KEY_ID = "last_device_id"
        private const val KEY_NAME = "last_device_name"

        private const val RETRY_INTERVAL_MS = 5_000L
        private const val CONNECT_TIMEOUT_MS = 20_000L
        private const val SCAN_TIMEOUT_MS = 120_000L
        private const val DISCOVERY_DELAY_MS = 300L
        private const val DEVICE_REPORT_INTERVAL_MS = 1_000L

        private const val MSG_PERMISSION =
            "Bluetooth permission was refused. Allow it for Pedal the World in Android settings."
        private const val MSG_BT_OFF = "Bluetooth is turned off."
        private const val MSG_NO_BLE = "This device has no Bluetooth LE."
        private const val MSG_LOCATION_OFF =
            "Location is turned off. This version of Android needs it on to find Bluetooth sensors."

        private val CSC_SERVICE: UUID = UUID.fromString("00001816-0000-1000-8000-00805f9b34fb")
        private val CSC_MEASUREMENT: UUID = UUID.fromString("00002a5b-0000-1000-8000-00805f9b34fb")
        private val FTMS_SERVICE: UUID = UUID.fromString("00001826-0000-1000-8000-00805f9b34fb")
        private val INDOOR_BIKE_DATA: UUID = UUID.fromString("00002ad2-0000-1000-8000-00805f9b34fb")
        private val POWER_SERVICE: UUID = UUID.fromString("00001818-0000-1000-8000-00805f9b34fb")
        private val POWER_MEASUREMENT: UUID = UUID.fromString("00002a63-0000-1000-8000-00805f9b34fb")
        private val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

        private val HEX = "0123456789abcdef".toCharArray()

        fun toHex(bytes: ByteArray): String {
            val out = CharArray(bytes.size * 2)
            for (i in bytes.indices) {
                val v = bytes[i].toInt() and 0xff
                out[2 * i] = HEX[v ushr 4]
                out[2 * i + 1] = HEX[v and 0x0f]
            }
            return String(out)
        }
    }
}
