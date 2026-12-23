# Pedal the World: game plan

Status: approved 29 November 2026. All eight recommended choices below (D1 to
D8) were accepted as written. The answers to section 5 and what they change
are in section 5.

Progress (29 November 2026):
- **Built and playable:** M1 the World Tour loop, M2 scoring and feel, M3 menu,
  riders and settings, M4 records and split times, M5 passport, badges and the
  weekly goal, M6 music, M7 sprint zones and wrong-answer difficulty, M9 look
  and feel.
- **Redesign (29 November 2026):** one look across every screen. The main menu
  is one Start button with the ride length beside it; ride style, scenery
  speed and the difficulty settings sit behind a gear (the main menu's, and
  the pause menu's during a ride). A thin slider above the road shows how
  close the next view is.
- **M6 music is built:** five tracks are bundled in `assets/music/` (about
  26 MB, sources and licences in `assets/music/CREDITS.md`), with a Music
  setting (off, quiet, medium, loud) and the required credits in Settings.
  Nobody has listened to them in the game yet.
- **M8 Android: the web side is built, the app is written but never built.**
  The game reads a Bluetooth pedal sensor through the Android app's bridge or
  through Web Bluetooth, and was tested with a simulated sensor, never a real
  one. The Android project in `android/` has not been compiled: this Mac has
  no Android build tools.

**December 2026: the big fun update.** Where this differs from the plan
below, this is what the game does now.
- **A ride is a trip.** A plane carries her between countries while the next one
  loads, each answer is a postcard with a fact and the route so far on a map,
  and the end of a ride shows the whole route.
- **Clues.** Two light bulbs on the road bar each give a piece of trivia about the
  country (`src/data/clues.js`, never its name or language) and take one wrong
  choice away. The question comes up at the flag.
- **Questions adapt.** They start one step above easy and follow how she does
  (`src/core/tutor.js`); countries she missed come back. One "Questions" setting
  replaces the three difficulty settings. A miss gets a second try for half the points.
- **Every turn of the pedals counts.** Distance and points add up during
  questions and postcards too, and the clock waits while she rests.
- **94 countries, about 1,400 places**, each tried on live Street View. No more
  random points.
- **Choose the next flight.** After an answer she picks one of two journeys or
  lets the plane surprise her, which it does by itself after 24 seconds or a
  little pedalling. The 94 countries form 17 journeys (`src/data/journeys.js`).
  Finishing one is worth 500 points, and then it can be done again in gold: a
  stamp turns gold when its country has been guessed right three times.
- **Tailwind.** Pedalling fills a bar, measured against her own usual pace and
  never a fixed speed. When it is full she gets the country's third clue.
  Resting costs nothing, and what is left over carries on to the next country.
- **Golden stops** count double: about one in six, the first of the day, and
  the last of a ride. After the last one she can finish or add one more.
- **Traveller levels.** Every point she ever scores counts towards the next of ten
  levels, each with something new to ride along the road bar.
- **Recorded music** by musicians who share it freely (`assets/music/CREDITS.md`,
  credited in Settings). It is soft and muffled while she rests and opens up as
  she pedals. Earlier music is still in `assets/music/`, unused.
- **Safer:** a ride survives the bike being switched off, a Wi-Fi drop, a sensor
  that sleeps, and a road that runs out.
- The Android app has been built and runs on the bike with a cadence sensor.

**Why these mechanics.** The loop is look, wonder, find out, collect, choose,
and each step sets up the next:
- *A choice of her own* after each answer, with a journey nearly finished as the
  reason to fly once more.
- *Effort that pays.* The tailwind makes the last stretch to a full bar worth a
  push, on a good day or a tired one.
- *Surprise.* A golden stop can be the next one.
- *Goals at every distance:* a clue (seconds), a stamp (a minute), a journey (a
  ride or two), a level (days), a gold passport (months).
- *Nothing to lose.* No daily streak to break, no lives, no countdown that takes
  something away. A day off costs nothing; coming back is worth a golden stop.

## 1. The game in one paragraph

One main mode, **World Tour**. She picks a ride length and starts pedalling
down a road somewhere in the world. Every stretch of road ends in a
multiple-choice question: which country is this? The longer she rides before
answering, the fewer wrong choices are left, so pedalling buys clues and
knowing the answer early buys points. After each answer she flies on to a new
country, or stays on a road she likes. When the clock runs out she gets a
score, her split times, and new stamps in a passport that fills up over weeks.

## 2. Principles this plan follows

1. **One short loop.** Ride, look, guess, reward, next place: about a minute.
   Everything else hangs off that loop.
2. **Every pedal stroke pays.** Distance always scores, and pedalling harder
   always gets more of the game into the same ride.
3. **A real choice each minute.** Guess now for more points, or ride on for an
   easier question. A game is fun when its choices are not obvious.
4. **Never end the workout as a punishment.** A wrong answer costs a streak,
   never the ride. This is an exercise game first.
5. **Immediate feedback.** Every answer, milestone and record gets a sound and
   a visible reaction within a fraction of a second.
6. **Goals at three distances.** The next question (a minute), this ride's
   score (20 minutes), the passport and personal bests (weeks).
7. **It gets harder as she gets better,** and easier again after a miss.
8. **Hands stay on the handlebars.** Few taps, big targets, and anything that
   can advance by itself after a countdown does.

## 3. A ride, step by step

1. **Main menu.** One big Ride button, plus Passport, Records and Settings.
2. **Ride setup.** Pick 10, 20 or 30 minutes, or No limit. Tap Start.
3. **A leg.** She is dropped on a road in a random country and rides. The road
   bar along the bottom is the leg: the rider moves towards the flag, and the
   flag is the question. An "I know it!" button shows how many choices are
   left and what a right answer is worth now.
4. **The question.** At the flag (or when she taps "I know it!") the ride
   holds and the choices appear as big buttons.
5. **The reveal.** Right or wrong, the country lights up on a small world map
   with its flag and name. Points, streak and any new passport stamp pop in.
6. **Fly on or stay.** A "Flying on in 5…" countdown takes her to a new
   country without a tap. A "Stay here" button keeps her on this road for as
   long as she likes; a "Fly on" button stays on screen.
7. **Time's up.** When the clock reaches zero she finishes the leg she is on,
   then sees the summary: score, best streak, distance, split times, new
   records, new stamps. Ride again or back to the menu.

## 4. Decisions to approve

### D1. What ends a ride?

| Option | What it means |
|---|---|
| **A. A clock: 10, 20 or 30 minutes, or No limit — Recommended** | Score as much as you can in the time. |
| B. A fixed number of questions (today: 5) | Same length for everyone, however fast they ride. |
| C. Lives: three wrong answers and it is over | Classic arcade tension. |
| D. Endless, no score target | A free ride with questions. |

Why A: it is the only option where pedalling harder directly gets a higher
score, because more road means more countries in the same time. It also maps
onto how people exercise ("I'll do twenty minutes"). C would end a workout
early for a bad guesser, which is the opposite of the goal. B is what the app
does today, and it lets a slow rider score the same as a fast one.

### D2. When does the question come?

| Option | What it means |
|---|---|
| A. Only at the milestone | Your original idea, as described. |
| **B. At the milestone, or earlier by choice, with the choices shrinking as she rides — Recommended** | Start with 6 choices. Every 100 m pedalled, one wrong choice drops away, down to 3 at the milestone. Fewer choices left means fewer points. |
| C. Any time she likes, no milestone | Pure GeoGuessr pacing. |

Why B: it keeps your milestone quiz, and adds the one decision that makes
GeoGuessr tense: answer on a hunch or keep looking. Here "keep looking" means
"keep pedalling", so the game's core choice is tied to cycling. A is simpler
but gives her nothing to decide while riding. C lets her stop riding as soon
as she knows, which rewards cycling least.

### D3. How is cycling itself rewarded?

All of these can stack. The question is which go in the first version.

| Option | What it means |
|---|---|
| **A. Distance points: 1 point per 10 m pedalled — Recommended, first version** | Riding scores even through a run of wrong answers. |
| **B. The clock (from D1) and shrinking choices (from D2) — Recommended, first version** | Speed gets more countries; distance makes each one easier. |
| C. Sprint zones | Now and then a 20-second "Sprint!" with bonus points for beating her own usual pace. Recommended, but as a later milestone. |
| D. Tailwind | A steady bonus while she holds her own target pace. |

Why A and B first: they need no tuning to her fitness and are easy to read on
screen. Sprint zones are the most fun of the rest and give the ride variety,
but they need a few rides of data to set a fair target, so they come later.
D overlaps with C; I would build only one of them.

### D4. What happens after an answer?

| Option | What it means |
|---|---|
| A. Always a new country | Simple, constant novelty. |
| **B. A new country by default after a short countdown, with a "Stay here" button — Recommended** | Your "change, or decide to keep going". |
| C. Stay until she taps to move on | No surprise moves. |

Why B: moving on by default keeps a question coming every minute with no tap
needed. Staying is there for a beautiful road. While she stays, distance
points keep counting but there is no new question until she flies on, so
staying is a rest for the brain, not a way to farm points.

### D5. What does a wrong answer cost?

| Option | What it means |
|---|---|
| **A. The streak resets; nothing else — Recommended** | She still sees where it was and rides on. |
| B. A life (with D1 option C) | Ride can end early. |
| C. A time penalty | Seconds off the clock. |

Why A: losing a streak multiplier stings enough to matter, and the reveal map
turns every miss into something learned. B and C both shorten the workout.

### D6. What keeps her coming back?

| Option | What it means |
|---|---|
| **A. Passport: a stamp for every country guessed right — Recommended** | 81 countries to collect, grouped by continent. |
| **B. Personal bests: high score per ride length, fastest kilometre or mile, longest streak — Recommended** | Beating herself. |
| **C. A weekly goal: for example 3 rides a week — Recommended** | A streak that allows rest days. |
| D. A daily streak | Ride every day or lose it. |
| E. Rider levels from total distance | A number that only goes up. |

Why A, B and C: a collection gives a reason to want a specific next thing
("two more for all of Africa"), bests give a reason to push, and a weekly goal
builds the habit. I advise against D: daily streaks punish rest days and tend
to end in one bad week, after which people stop. E is cheap to add later if
she wants more.

### D7. Sound and music

| Option | What it means |
|---|---|
| **A. Sound effects made in code, plus a few royalty-free music tracks you approve — Recommended** | Effects for right, wrong, streak, milestone, countdown and record. Three to five music loops with their licences recorded in the repo. |
| B. Sound effects and music both made in code | No files, and the tempo could follow her pedalling. |
| C. Sound effects only; she plays her own music | Least work. |

Why A: effects are the cheapest way to make the game feel alive, and I can
synthesise good ones with no files. Music is different: what I can generate in
code will sound like a simple synth loop, and real tracks will sound much
better. I cannot compose audio files, so A means I shortlist free-licence
tracks and you pick. Music and effects get separate volume controls either
way, so C is always available to her as a setting.

### D8. What does the road bar show?

| Option | What it means |
|---|---|
| A. Progress to the next view (today) | Only meaningful in Leap and Time-lapse. |
| **B. Progress through the leg, with the flag as the question — Recommended** | Small marks along the road show where a choice drops away. |

Why B: the flag becomes the thing she is riding towards, in every ride style.
This also answers the problem from last time, when the bar had no job outside
Leap. The picture's drift already shows that the next view is coming.

## 5. Answers, and what they change

1. **Pedal input: it will be an Android app.** An app can read a Bluetooth
   pedal sensor, which Firefox cannot. See D9 below for how.
2. **Miles** are the default unit. Kilometres stay available as a setting.
3. **Several riders:** a profile system in Settings. Each profile has its own
   records, passport, weekly goal and settings.
4. **No fitness calibration.** The main rider is a beginner, so nothing
   measures her pace or sets targets from it. Everything that makes the game
   harder or easier is a setting instead:
   - ride length, and whether there is a clock at all
   - leg length (how far to each question)
   - how many choices a question starts and ends with
   - how alike the wrong choices are (far-apart countries, or neighbours)
   - sprint zones: off by default, with a target speed she sets by hand

### D9. How it becomes an Android app (confirmed: option A)

| Option | What it means |
|---|---|
| **A. Keep the game as it is and wrap it in a thin Android app — Recommended** | The app is a full-screen window onto the same web code, plus a small native part that reads the Bluetooth pedal sensor and hands the speed to the game. |
| B. Rewrite the game as a native Android app | Start again in Kotlin with Google's Android Street View SDK. |

Why A: everything built so far carries over unchanged, the ride styles and
their tests included, and the game can still be developed and tried in a
desktop browser with the test pedals. The speed source is already a swappable
part (`SpeedSource` in `src/contracts.js`), so the native side only has to
feed it numbers. B would discard the current code and its Street View motion
work for no gain the player would see.

Open items for D9: which Bluetooth signal the bike or a clip-on sensor sends,
and this Mac has no Android build tools installed yet (no Android SDK, adb or
Gradle), so milestone 8 starts with installing Android Studio.

## 6. Draft scoring (all numbers are starting points to tune)

| Thing | Value |
|---|---|
| Leg length | 0.2 miles pedalled (about a minute at 12 mph) |
| Choices | 6 at the start, one fewer every third of the leg, 3 at the milestone |
| Right answer | 100 points, plus 50 for each choice above 3 still on the board (so 250 with all 6) |
| Streak | 3 in a row: ×1.5. 5 in a row: ×2. Resets on a miss |
| Distance | 1 point per 10 m pedalled (about 160 a mile) |
| Wrong answer | 0 points, streak resets |
| Ride end | Clock at zero, then finish the current leg |

Legs are measured in metres she really pedals, not metres of road, so the
"Travel ×3" scenery setting changes how much she sees but not how hard a leg
is. In a 20-minute ride at 12 mph that is about 18 countries, with roughly a
fifth of the score coming from distance alone. The clock only runs while she
is riding: time spent on a question or its answer is free.

## 7. Milestones

Each one ends with the app playable and the tests passing.

**M1. The World Tour loop.** New game logic (legs, clock, shrinking choices,
fly on or stay, finish-the-leg ending) with tests. One Ride button replaces
Explore and Guess the World. Done when a full timed ride can be played start
to summary with the test pedals.

**M2. Scoring and feel.** Points, streak multiplier and distance points on
screen; score pop-ups; sound effects; the reveal with world map and flag; the
road bar as the leg with choice marks. Done when every answer and milestone
has a sound and a visible reaction.

**M3. Menu and settings.** Main menu (Ride, Passport, Records, Settings), ride
setup, rider profiles (add, switch, rename, remove), and settings for units,
ride style, scenery speed, effects and music volume, the difficulty settings
listed in section 5, and reset. A three-card "how to play" on first run. Done when nothing
needs editing in a file to change a preference.

**M4. Records and split times.** High score per ride length, lifetime totals,
split time for every kilometre or mile during a ride, fastest split and
longest streak as personal bests, a list of recent rides, all kept per
profile. Saved data moves to a new versioned format without losing today's
stats (they become the first profile). Done when the summary
calls out each new record.

**M5. Passport and weekly goal.** Stamp page by continent, a "new stamp"
moment in the reveal, badges for firsts (first 10 km, a full continent, a
streak of 5), and the weekly ride goal on the main menu.

**M6. Music.** Track shortlist for your approval, a player that starts on the
Start tap, crossfades between tracks and ducks under effects.

**M7. Depth.** Sprint zones (off by default, target speed set by hand), and
the "how alike are the wrong choices" setting: other continents on easy,
neighbouring countries on hard.
Possibly a "ride of the day" where the route is the same all day.

**M8. The Android app.** Runs alongside the others. Install the Android build
tools, wrap the game (D9), read the Bluetooth pedal sensor and feed it to the
game as its speed source, check performance on the bike's own screen
(Time-lapse is the style most likely to struggle there), and show clear
messages when the connection or the sensor drops.

**M9. Look and feel.** Added 29 November 2026 at your request: make the app
appealing to look at, not just usable. One visual identity across every
screen: an illustrated main menu with a little motion, buttons and cards with
depth, drawn icons in place of emoji where emoji look weak, screen-to-screen
transitions, passport stamps that look like stamps, a small chart of the
weeks on the Records screen, and confetti for a new record or a new stamp.
Done when every screen shares the same look and nothing reads as a plain form.
It comes after the screens of M4, M5 and M7 exist, so the pass covers them all.

Order: M4, M5, M7, then M9, with M6 (music) and M8 (Android) alongside. M6
needs your approval of the tracks before any are downloaded. M8 needs Android
build tools installed on this Mac and the bike's Bluetooth signal identified.

## 8. Not in this plan

- Online leaderboards or accounts: the app is a static site with no server.
- A second game mode. "No limit" and "Stay here" cover the old Explore.
- Mapillary imagery: archived.

## 9. Risks

- **Pedal input** depends on what the bike broadcasts; it may need a clip-on
  Bluetooth cadence sensor.
- **The bike's screen** is old; nothing has been run on it since the ride
  styles were added.
- **Country coverage** is a hand-made list of 81 countries. Some drops land
  far from the country's typical scenery, and a few may have thin coverage.
- **Music** depends on finding tracks whose licences allow this use.

## 10. Music (all five bundled on 29 November 2026)

Researched 29 November 2026 from the listing and licence pages; nobody has
listened to these yet, so the moods are the artists' own descriptions.

| Track | Artist | Licence | Size | Mood |
|---|---|---|---|---|
| Chill lofi inspired (loop edit) | omfgdude, loop by qubodup | CC0, no credit needed | 2.4 MB | calm lo-fi piano, loops cleanly |
| Carefree | Kevin MacLeod | CC BY 4.0, credit required | 6.6 MB | bright ukulele and marimba |
| Bossa Antigua | Kevin MacLeod | CC BY 4.0, credit required | 9.1 MB | relaxed bossa nova, the "travel" one |
| Funky House | Of Far Different Nature | CC0 | 2.8 MB | sunny and more energetic |
| Easy Lemon | Kevin MacLeod | CC BY 4.0, credit required | 5.1 MB | calm guitar and marimba |

Alternates: "Travel to the Horizon" by Komiku (CC0, 4 MB, short) and
"Countryside" by TAD (CC0, 2.2 MB). Sources are opengameart.org and
incompetech.com. Credits for the CC BY tracks are shown in Settings.
FreePD, the plan's first idea, has closed. Pixabay was ruled out because its
licence forbids offering the files on their own, which a public repository does.
