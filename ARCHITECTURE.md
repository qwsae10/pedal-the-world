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
- Types live in `src/contracts.js`. Keep it in step with the code.
- Distances are metres, speeds are metres/second, headings are degrees 0-360
  clockwise from north, times are milliseconds.

## Layout

```
index.html
src/contracts.js            shared JSDoc types
src/config.js               API key and tunable constants
src/core/geo.js             haversine, bearing, angleDiff, pointInPolygon
src/core/speed/simulated.js SimulatedSpeedSource
src/core/rideEngine.js      turns speed samples into movement along panoramas
src/core/glide.js           Glide style: plans the zoom and fades of two stacked panoramas
src/core/jumpPlanner.js     Leap, Time-lapse, Hop and Cut styles: plans when the picture jumps
src/core/countries.js       country lookup and answer options
src/core/dropper.js         picks the next country and a place in it to ride
src/core/tourGame.js        World Tour: legs, clues, questions, second tries and score
src/core/tutor.js           keeps the questions at the right level for each rider
src/core/clues.js           what the light bulbs on the road bar say, and the clue the tailwind brings
src/core/journeys.js        journeys: progress, which two to offer next, which are finished
src/core/tailwind.js        the bar that pedalling fills, measured against her own usual pace
src/core/traveller.js       traveller levels from every point she has scored
src/core/rideMeter.js       distance and the ride clock, which run whenever she pedals
src/core/rideKeeper.js      saves the ride in progress, so switching the bike off loses nothing
src/core/nextGoal.js        the one thing worth coming back for
src/core/settings.js        every setting a rider can change, as a list of choices
src/core/profiles.js        rider profiles: settings, records, passport, saved as one document
src/core/rideRecord.js      what a finished ride adds to a rider's profile
src/core/rideLog.js         what happened on each ride, moment by moment, kept on the device
src/core/flyOn.js           the wait before the next country, filled by time and pedalling
src/data/places.js          towns and sights a leg can start in, each tried on Street View (tools/check-places.cjs)
src/data/facts.js           greetings, languages and a fact for each country's postcard
src/data/clues.js           three pieces of trivia for each country
src/data/journeys.js        the 17 journeys the countries belong to
src/core/splits.js          mile or kilometre split times
src/core/passport.js        country stamps and badges
src/core/weeklyGoal.js      rides this week against the weekly goal
src/core/sprint.js          sprint zones (optional)
src/core/speed/bleParsers.js  Bluetooth bike sensor packets into speed
src/data/countries.json     simplified country polygons
src/maps/googlePano.js      PanoProvider backed by Google StreetViewService
src/ui/**                   screens and the ride view
src/ui/rideView.js          the picture during a ride, in the chosen ride style
src/ui/streetView.js        Glide's view (applies the glide planner)
src/ui/jumpView.js          the jump styles' view (applies the jump planner)
src/ui/panoStage.js         stacked Google panoramas with hidden loading
src/ui/tileWatch.js         tells when a panorama's picture has finished arriving
src/ui/roadBar.js           the road bar: past the clues to the flag, which is the question
src/ui/rideScreen.js        the ride: joins the engine, the meter, the game and the picture
src/ui/flight.js            the plane between countries, hiding the loading
src/ui/clueCard.js          a clue or other short news over the road
src/ui/tailwindMeter.js     the tailwind bar under the ride numbers
src/ui/levelBar.js          her traveller level and the way to the next one
src/ui/pauseMenu.js         the pause menu
src/ui/sprintPanel.js       sprint zones on screen (optional)
src/ui/speed.js             where speed comes from: the sensor, or the test pedals
src/ui/home.js              main menu: Start riding, her world map, records, and a gear for the rest
src/ui/settingsScreen.js    settings, drawn from src/core/settings.js
src/ui/ridersScreen.js      rider profiles: add, switch, rename, remove
src/ui/howTo.js             the how-to-play cards
src/ui/settingRow.js        one setting as a row of choices (Settings and the pause menu's gear)
src/ui/tourOverlay.js       the question, the postcard with the answer, and the end of the ride
src/ui/worldMap.js          the world map: her stamps, and the route of the trip
src/ui/sound.js             sound effects made in code
src/ui/music.js             recorded tracks that open up as she pedals (tools/prepare_music.py)
src/ui/recordsScreen.js     bests, totals, weeks and recent rides
src/ui/passportScreen.js    stamps by journey, shapes of the countries still to find, badges
src/ui/silhouette.js        a country's shape, small and plain
src/ui/bikeSensor.js        the Bluetooth pedal sensor (Android bridge or Web Bluetooth)
src/ui/sensorPanel.js       "Bike sensor" in Settings
src/ui/scenery.js           the picture behind the main menu
src/ui/icons.js             drawn icons
src/ui/confetti.js          confetti for records and new stamps
android/                    the Android app: a full-screen window onto the game plus
                            Bluetooth. See android/README.md
tests/*.test.js             pure-logic tests
tests/harness.js            tiny test runner (works in jsc and in a browser)
tests/index.html            runs all tests in a browser
tools/check-places.cjs      tries every place on live Street View
tools/prepare_music.py      makes the recorded ride music the same loudness and size
tools/make_music.py         composed the earlier tunes in assets/music/tunes/, unused now
tools/pretend-rider.cjs     plays whole rides in a browser and saves pictures and a report
lab/                        ride style lab: the app's ride styles side by side on a
                            fixed road, for tuning (open lab/, or lab/?test=1 for
                            the blind taste test). Not linked from the app
archive/places/             how the first list of places was made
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
