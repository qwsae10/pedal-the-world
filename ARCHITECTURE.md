# BikeApp architecture

A static web app: plain ES modules, no build step, no npm. Serve the folder with
`python3 -m http.server 8080` and open http://localhost:8080.

Target: a large touchscreen on an exercise bike (Android 8.1, modern Firefox),
also any desktop browser. No typing anywhere. Big touch targets (min 72px).

## Rules for every module

- Plain JavaScript ES modules with JSDoc types. No TypeScript, no bundler, no CDN
  libraries other than the Google Maps JS API.
- Every preference is a rider setting (src/core/settings.js), saved in the
  rider's profile. Nothing is read from or written to localStorage directly.
- `src/core/**` is pure logic: it must not touch `window`, `document`, `google`
  or `localStorage` directly. Anything external is injected (see contracts).
  This keeps it testable in `jsc` and swappable on the bike.
- Types live in `src/contracts.js`. Do not change that file; if a contract is
  wrong, say so in your report.
- Distances are metres, speeds are metres/second, headings are degrees 0-360
  clockwise from north, times are milliseconds.

## Layout

```
index.html
src/contracts.js            shared JSDoc types (architect-owned)
src/config.js               API key and tunable constants (architect-owned)
src/core/geo.js             haversine, bearing, angleDiff, pointInPolygon
src/core/speed/simulated.js SimulatedSpeedSource
src/core/rideEngine.js      turns speed samples into movement along panoramas
src/core/glide.js           Glide style: plans the zoom and fades of two stacked panoramas
src/core/jumpPlanner.js     Leap, Time-lapse, Hop and Cut styles: plans when the picture jumps
src/core/countries.js       country lookup, random points, answer options
src/core/dropper.js         finds a random Street View start
src/core/tourGame.js        World Tour: legs, questions, score and the ride clock
src/core/settings.js        every setting a rider can change, as a list of choices
src/core/profiles.js        rider profiles: settings, records, passport, saved as one document
src/core/rideRecord.js      what a finished ride adds to a rider's profile
src/core/rideLog.js         what happened on each ride, moment by moment, kept on the device
src/core/flyOn.js           the wait before the next country, filled by time and pedalling
src/data/places.js          towns and sights a leg can start in (tools/build_places.py, tools/sights.json)
src/core/splits.js          mile or kilometre split times
src/core/passport.js        country stamps and badges
src/core/weeklyGoal.js      rides this week against the weekly goal
src/core/sprint.js          sprint zones (optional)
src/core/speed/bleParsers.js  Bluetooth bike sensor packets into speed
src/core/storage.js         high score and lifetime stats
src/data/countries.json     simplified country polygons
src/maps/googlePano.js      PanoProvider backed by Google StreetViewService
src/ui/**                   screens and the ride view
src/ui/rideView.js          the picture during a ride, in the chosen ride style
src/ui/streetView.js        Glide's view (applies the glide planner)
src/ui/jumpView.js          the jump styles' view (applies the jump planner)
src/ui/panoStage.js         stacked Google panoramas with hidden loading
src/ui/tileWatch.js           tells when a panorama's picture has finished arriving
src/ui/roadBar.js           the road bar: progress to the next view (Leap, Time-lapse)
src/ui/home.js              main menu: Start riding, passport, records, and a gear for the rest
src/ui/settingsScreen.js    settings, drawn from src/core/settings.js
src/ui/ridersScreen.js      rider profiles: add, switch, rename, remove
src/ui/howTo.js             the how-to-play cards
src/ui/settingRow.js        one setting as a row of choices (Settings and the pause menu's gear)
src/ui/tourOverlay.js       the question, the answer and the ride summary
src/ui/worldMap.js          the small world map in the answer
src/ui/sound.js             sound effects made in code
src/ui/music.js             background music from bundled tracks
src/ui/recordsScreen.js     bests, totals, weeks and recent rides
src/ui/passportScreen.js    country stamps and badges
src/ui/bikeSensor.js        the Bluetooth pedal sensor (Android bridge or Web Bluetooth)
src/ui/sensorPanel.js       "Bike sensor" in Settings
src/ui/scenery.js           the picture behind the main menu
src/ui/icons.js             drawn icons
src/ui/confetti.js          confetti for records and new stamps
android/                    the Android app: a full-screen window onto the game plus
                            Bluetooth. Never built: see android/README.md
tests/*.test.js             pure-logic tests
tests/harness.js            tiny test runner (works in jsc and in a browser)
tests/index.html            runs all tests in a browser
tools/pretend-rider.cjs     plays whole rides in a browser and saves pictures and a report
lab/                        ride style lab: the app's ride styles side by side on a
                            fixed road, for tuning (open lab/, or lab/?test=1 for
                            the blind taste test). Not linked from the app
archive/mapillary/          shelved Mapillary experiments, not part of the app
```

## What Google's viewer can and cannot do (measured in desktop Chrome)

- It has no move animation: `setPano` is a plain cut, and so is its own road arrow.
- A panorama loaded straight into the visible viewer goes black, then blurry, and
  is sharp only after about a second. Asking for the next one sooner cancels it.
- A panorama that has had that second in a hidden viewer cuts in clean. So every
  picture needs about a second's head start out of sight, and two viewers can
  show roughly one sharp new picture a second.
- Zoom changes are smooth and cheap. Billing is per viewer created, not per panorama.

## Running tests without Node

```
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/all.js
```

`jsc` has `print`, not `console`. It has no `fetch`, no `setTimeout` loop to rely
on and no JSON module imports, so core modules take data and clocks as arguments.
