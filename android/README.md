# Pedal the World: Android wrapper

A thin Android app for the exercise-bike screen. It shows the web game full screen in a
WebView and adds a small Bluetooth LE part that finds the bike's sensor and forwards its raw
notifications to the page. All game logic and all parsing of sensor packets stay in the web
code. The native side only forwards bytes.

- Runs on Android 8.0 (API 26) and up. Built for the bike's Android 8.1 (API 27) screen.
- Kotlin, one `app` module, Gradle Kotlin DSL, AndroidX only (`core`, `activity`).
- Android Gradle plugin 9.5.3, Gradle 9.6.1, compileSdk 37, targetSdk 36.

This project has not been built yet. It was written on a machine with no Android SDK.
Expect to fix small problems on the first build.

## What you need

- **Android Studio Rabbit 2 (2026.2.2) or newer.** Older versions do not support AGP 9.5.
  If you have to use an older Studio, lower the AGP version in `build.gradle.kts` to one that
  Studio supports (9.4.x for Rabbit 1 or Quail 4).
- Android SDK Platform 37. Studio offers to install it the first time you sync.
- A USB cable from the computer to the bike screen.

## First build

1. In Android Studio, choose **File > Open** and select this `android/` folder (not the
   repository root).
2. Let Gradle sync. Studio reads `gradle/wrapper/gradle-wrapper.properties` and downloads
   Gradle 9.6.1. If it says the wrapper is missing or asks which Gradle to use, accept its
   offer to use or create the Gradle wrapper.
3. Create the wrapper scripts so the project also builds from a terminal. In the **Gradle**
   tool window, open **PedalTheWorld > Tasks > build setup** and double-click **wrapper**.
   This writes `gradlew`, `gradlew.bat` and `gradle/wrapper/gradle-wrapper.jar`. Commit
   those files. (With Gradle installed you can also run `gradle wrapper` in this folder.)
4. Build with **Build > Make Project**, or run `./gradlew assembleDebug` in a terminal.

## Install on the bike over USB

1. On the bike screen, open **Settings > About tablet** (or **About device**) and tap
   **Build number** seven times to unlock developer options.
2. In **Settings > System > Developer options**, turn on **USB debugging**.
3. Connect the USB cable. On the bike screen, accept the "Allow USB debugging?" prompt.
   Tick "Always allow from this computer".
4. In Android Studio, choose the bike in the device menu on the toolbar. Then press
   **Run** (the green triangle) with the `app` configuration. Or from a terminal:

   ```sh
   ./gradlew installDebug
   adb shell am start -n io.github.qwsae10.pedaltheworld/.MainActivity
   ```

5. The first time you tap the game's "connect sensor" control, Android asks for permission.
   On Android 8.1 this is the Location permission, which Android needs before it allows a
   Bluetooth scan. On Android 12 and newer it is "Nearby devices".
   On Android 11 and older, **Location must also be switched on** in quick settings, or
   scans find nothing. The app reports this to the page as an error.

A debug build is fine for one bike. For a release build, use **Build > Generate Signed App
Bundle or APK > APK** and create a keystore. Keep the keystore safe. An update signed with a
different key has to be installed by uninstalling first, which deletes the game's saved
records (they live in the WebView's localStorage inside the app's data).

Keep the Android System WebView on the bike up to date (Play Store > Android System WebView).
The game is modern JavaScript, and the WebView that shipped with Android 8.1 is too old for
it. To see which WebView version is installed, open `chrome://inspect` (see below).

## Changing the game URL

The app loads the `GAME_URL` build config field.

- **Release builds** always use `hostedGameUrl` in `app/build.gradle.kts`, which is
  `https://qwsae10.github.io/pedal-the-world/`. Edit it there to change it.
- **Debug builds** use the same URL unless the Gradle property `pedal.debugGameUrl` is set.
  Set it in `~/.gradle/gradle.properties` (so it is not committed and Studio's Run button
  picks it up):

  ```properties
  pedal.debugGameUrl=http://localhost:8000/
  ```

  or pass it on the command line: `./gradlew installDebug -Ppedal.debugGameUrl=http://localhost:8000/`.

Only the game's own origin (scheme, host and port of `GAME_URL`) and Google's map domains
load inside the app. Any other link opens in the system browser. The Google domains are
listed in `isGoogleMapsUri()` in `MainActivity.kt`.

### Using a development server

Release builds allow HTTPS only. Debug builds use
`app/src/debug/res/xml/network_security_config.xml`, which allows plain HTTP to
`localhost` and `127.0.0.1`.

**Over USB (recommended).** Serve the web game from the computer on, for example, port 8000
with any static file server. Then forward the bike's port 8000 to the computer:

```sh
adb reverse tcp:8000 tcp:8000
```

Set `pedal.debugGameUrl=http://localhost:8000/` and run the debug build. The browser treats
`localhost` as a secure context, so web APIs that need HTTPS still work. Run `adb reverse`
again after each reconnect of the cable.

**Over the LAN.** Use the computer's address, for example
`pedal.debugGameUrl=http://192.168.1.20:8000/`, and add the same IP address as a `<domain>`
line in the debug network security config. Wildcards are not allowed. A plain-HTTP LAN
address is not a secure context, so some web APIs may be missing. Note: if `targetSdk` is
ever raised to 37 (Android 17), LAN access also needs the new `ACCESS_LOCAL_NETWORK`
runtime permission on Android 17 devices. `localhost` through `adb reverse` avoids that.

## The JavaScript bridge

The page gets `window.BikeBridge` with these methods. All take and return strings or nothing:

| Method | What it does |
|---|---|
| `scan()` | Asks for permissions if needed, then scans for sensors advertising Cycling Speed and Cadence (0x1816) or Fitness Machine (0x1826). Scanning stops by itself after 2 minutes. |
| `stopScan()` | Stops scanning. |
| `connect(deviceId)` | Connects to a found device (its MAC address). Subscribes to CSC Measurement (0x2A5B) and/or Indoor Bike Data (0x2AD2). |
| `disconnect()` | Disconnects **and forgets** the device, so it is not reconnected next time. |
| `getState()` | `{"state":"...","deviceId":"...","deviceName":"..."}` |
| `version()` | The app's version name, for example `1.0.0`. |

The app calls `window.onBikeBridge(jsonString)`, if that function exists, with one JSON string:

```text
{"type":"state","state":"idle|scanning|connecting|connected|error","message":"..."}
{"type":"device","id":"AA:BB:CC:DD:EE:FF","name":"...","rssi":-60,"services":["csc","ftms"]}
{"type":"data","kind":"csc|ftms","hex":"030a00..."}
```

Behaviour the page should know about:

- **Call `getState()` when the page loads.** The app reconnects to the last sensor as soon as
  it starts, often before the page has defined `onBikeBridge`, and state events sent before
  then are lost.
- `state` is one value. It is `connected` or `connecting` whenever a sensor connection
  exists or is in progress, even while a scan is running. Otherwise it is `scanning`,
  `error` or `idle`. An error is always sent as an `error` event, even during a connection,
  and is then followed by the current state if that is not `error`.
- After a dropped connection, the app tries again every 5 seconds while it is in front.
  Between tries the state is `error`, with a message such as "Lost the connection to the
  sensor. Reconnecting."
- `device` events repeat at most once a second per device while scanning.
- The bridge only acts on calls when the top-level page is the game's origin. Events are
  only delivered to that origin.
- **Back button (an addition to the contract).** When the user presses back, the app calls
  `window.onBikeBridge('{"type":"back"}')`. If the call **returns `true`**, the page has
  handled it (closed a menu, for example). Otherwise the app goes back in WebView history,
  or, on the first page, shows "Press back again to leave" and leaves on a second press.

## Testing without a bike

1. **Chrome remote debugging.** Debug builds allow WebView debugging. Connect the bike (or
   any Android phone) over USB, open `chrome://inspect` in Chrome on the computer, and click
   **inspect** under the app's WebView. In the console:

   ```js
   window.onBikeBridge = (j) => { console.log(JSON.parse(j)); };
   BikeBridge.version();
   BikeBridge.getState();
   BikeBridge.scan();      // expect a permission prompt, then {"type":"state","state":"scanning"}
   BikeBridge.stopScan();
   ```

2. **Fake sensor data.** Feed the page's own handler made-up packets to exercise the
   JavaScript parsers. These two CSC Measurement packets (crank data only) are one crank
   revolution apart, one second apart, so 60 rpm:

   ```js
   window.onBikeBridge(JSON.stringify({type: "data", kind: "csc", hex: "020a000004"}));
   window.onBikeBridge(JSON.stringify({type: "data", kind: "csc", hex: "020b000008"}));
   ```

3. **A real BLE signal without the bike.** A second phone running a BLE peripheral
   simulator (for example the GATT server in nRF Connect for Mobile) can advertise service
   0x1816 with a notifying 0x2A5B characteristic. The app should list it, connect and
   forward its notifications.
4. **No Bluetooth at all.** The game's on-screen test pedals work without any of this, so
   the app also runs on devices with no Bluetooth LE.
5. **Logs.** `adb logcat -s BleManager MainActivity PedalWeb` shows Bluetooth events and,
   in debug builds, the page's console messages.

## Files

- `app/src/main/java/.../MainActivity.kt`: full-screen WebView, back button, permissions,
  link policy, "No connection" view.
- `app/src/main/java/.../BleManager.kt`: scanning, connecting, subscribing, reconnecting.
- `app/src/main/java/.../BikeBridge.kt`: the `window.BikeBridge` object.
- `app/src/main/res/xml/network_security_config.xml`: HTTPS only (release).
- `app/src/debug/res/xml/network_security_config.xml`: adds HTTP to localhost (debug).
