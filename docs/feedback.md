# Seeing what the rider sees

Two ways to learn how the game plays, and both write the same kind of ride log.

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

## Real rides

Every ride on the bike keeps a log (`src/core/rideLog.js`): each country and how
long it took to load, each question, answer and how long she thought, pauses,
turns, "Stay here", speed every five seconds, how the ride ended, and her one-tap
answer to "How was that ride?". It has the rider's profile id, not their name.
The last 30 rides stay on the bike.

Once the bike has a key, it also sends each log, and a copy of all riders'
records, to the private repository named by `LOG_REPO` in `src/config.js`:

- `rides/<date and time>.json`, one per ride
- `backup/riders.json`, the latest records, which do include rider names.
  GitHub's history keeps the earlier copies.

It sends when a ride ends and whenever the main menu opens. With no connection,
rides wait for next time. Settings > More settings > Ride logs shows when it
last sent and has a "Send now" button.

### Giving the bike its key (once)

1. On GitHub, make a private repository called `pedal-the-world-rides`.
2. Make a [fine-grained token](https://github.com/settings/personal-access-tokens/new).
   Repository access: only `pedal-the-world-rides`. Permissions: Contents, read
   and write. Nothing else.
3. With the bike plugged into the Windows laptop, run these, with the token in
   place of `TOKEN`:

   ```
   C:\platform-tools\adb.exe shell am force-stop io.github.qwsae10.pedaltheworld
   C:\platform-tools\adb.exe shell am start -n io.github.qwsae10.pedaltheworld/.MainActivity --es url https://qwsae10.github.io/pedal-the-world/#logkey=TOKEN
   ```

   This needs the debug build of the app, which is the one the Android README
   installs.
4. Settings > More settings > Ride logs should say "Sent to your private GitHub
   repository".

Do not put the token in this repository, which is public. When the token expires,
"Last try: GitHub refused the key" shows in the same place: make a new one and
repeat step 3. To stop sending, delete the token on GitHub.
