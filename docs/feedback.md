# Seeing what the rider sees

## The pretend rider

`tools/pretend-rider.cjs` plays a whole ride in a real browser with real Street
View and saves pictures, the ride log and a short report. Use it to look at a
change before the bike gets it.

```
python3 -m http.server 8080 &
node tools/pretend-rider.cjs --rider beginner --minutes 10
```

Riders are `beginner`, `steady` and `racer`. For a quick look add
`--stop-after 75`, which ends the ride after about that many seconds. Output goes
to `.local/rides/`, which is not committed. It guesses at random, so it cannot
say whether the questions are too hard or the game is fun.

## The ride log

Every ride, pretend or real, keeps a log on the device it was ridden on
(`src/core/rideLog.js`): each country and how long it took to load, each
question, answer, miss and how long it took, roads that ran out, the sensor
coming and going, pauses, turns, "Stay here", speed every
five seconds, and how the ride ended. The last 30 rides are kept. Nothing is
sent anywhere.

Sending real rides from the bike to a private GitHub repository was built and
then shelved on 22 December 2026. It is in commit
`f590a8b0e4ce92bbdc6a6f47ef6c29ae59596054`:
`src/core/rideSync.js`, its Settings panel, a one-tap "How was that ride?" and
the setup steps in that commit's copy of this file.
