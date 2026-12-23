// The ride: World Tour played on the road. This screen joins the ride engine
// (movement along the road), the ride meter (distance and clock), the tour game
// (questions, score) and the ride view (the picture).
import { createRideEngine } from '../core/rideEngine.js';
import { createRideMeter } from '../core/rideMeter.js';
import { createDropper } from '../core/dropper.js';
import { createTourGame } from '../core/tourGame.js';
import { createTutor } from '../core/tutor.js';
import { cluesFor } from '../core/clues.js';
import { nextGoal } from '../core/nextGoal.js';
import { journeyOf, journeyProgress, offerJourneys, JOURNEY_BONUS, GOLD_COUNT } from '../core/journeys.js';
import { travellerLevel } from '../core/traveller.js';
import { createTailwind } from '../core/tailwind.js';
import { weekProgress, rodeToday } from '../core/weeklyGoal.js';
import { createFlyOn } from '../core/flyOn.js';
import { createSplitTracker, splitLengthFor } from '../core/splits.js';
import { formatDistance, formatDuration, formatWhole, distanceWord, count } from './format.js';
import { el, clear } from './dom.js';
import { createRideView } from './rideView.js';
import { createRoadBar } from './roadBar.js';
import { createHud } from './hud.js';
import { createSpeedSource } from './speed.js';
import { createSimulatorPanel } from './simulatorPanel.js';
import { createTourOverlay } from './tourOverlay.js';
import { createFlight } from './flight.js';
import { createClueCard } from './clueCard.js';
import { createTailwindMeter } from './tailwindMeter.js';
import { createPauseMenu } from './pauseMenu.js';
import { createSprintPanel } from './sprintPanel.js';
import { createWakeLock } from './wakeLock.js';
import { createWorldMap } from './worldMap.js';
import { flagOf } from './flags.js';
import { icon } from './icons.js';
import { confetti } from './confetti.js';

const IDLE_HINT_MS = 3000;
const NO_SENSOR_MS = 20000;    // still asleep after this long: offer another way to ride
const STALE_SPEED_MS = 1500;   // a source should emit at least four times a second
const KEEP_EVERY_MS = 10000;
const RETRY_DROP_MS = 2500;
const SLOW_PICTURE_MS = 6000;
const NO_PICTURE_MS = 12000;   // Google is not giving this place's picture: try another one nearby
const SLOW_TEXT = 'The internet is slow. Still trying…';
const BRISK_MPS = 6;           // about 13 mph: the music is at its fullest from here up
const ARROW_SVG = '<svg viewBox="0 0 24 24" width="52" height="52" aria-hidden="true" focusable="false"><path d="M12 3 L20 13 H14.5 V21 H9.5 V13 H4 Z" fill="currentColor"/></svg>';

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

function turnLabel(rel) {
  const a = Math.abs(rel);
  if (a < 25) return 'Straight on';
  const side = rel < 0 ? 'left' : 'right';
  return a < 60 ? `Bear ${side}` : `Turn ${side}`;
}

/** A quick pulse to draw the eye to something that just changed. */
function bump(node) {
  node.classList.remove('is-bump');
  void node.offsetWidth;
  node.classList.add('is-bump');
}

/**
 * @param {Object} ctx  see src/main.js
 * @param {number} rideMinutes  length of the ride; 0 = no limit
 * @param {{home: () => void, ride: (minutes: number) => void}} nav
 */
export function createRideScreen(ctx, rideMinutes, nav) {
  const { maps, provider, countries, places, facts, profiles, keeper, config, sound, music, rideLogs } = ctx;
  sound.unlock();   // this screen opens from a tap, so sound is allowed from here on
  keeper.recover();
  // The rider as the ride begins. Settings changed in the pause menu are saved as they happen.
  const rider = profiles.active();
  const { settings } = rider;
  const units = settings.units;
  const timed = rideMinutes > 0;

  // ---- the ride itself ----
  const engine = createRideEngine({ provider });
  engine.setMultiplier(settings.travelMultiplier);
  const meter = createRideMeter();
  const tutor = createTutor({ learning: rider.learning, questions: settings.questions, facts, isStamped: (c) => !!rider.passport[c] });
  const dropper = createDropper({ provider, countries, places, rng: Math.random, weigh: tutor.weigh, isStale: tutor.isStale });
  const game = createTourGame({
    dropper, countries, rng: Math.random, rideMinutes, rules: tutor.rules, cluesFor,
    welcomeGold: rider.rides.length > 0 && !rodeToday(rider.rides.map((r) => r.at), Date.now(), { tzOffsetMin: -new Date().getTimezoneOffset() }),
    config: { LEG_LENGTH_M: settings.legLengthM },
  });
  const splits = createSplitTracker({ splitLengthM: splitLengthFor(units) });
  const timesRight = Object.fromEntries(Object.entries(rider.passport).map(([code, s]) => [code, s.count]));   // this ride's right answers are added as they come
  const countRight = (code) => timesRight[code] || 0;
  const { totalDistanceM, totalTimeMs } = rider.stats;
  const tailwind = createTailwind({ fillM: settings.legLengthM * config.TAILWIND_FILL, usualMps: totalTimeMs > 0 ? totalDistanceM / (totalTimeMs / 1000) : 0 });
  let bestSplitMs = rider.bests.fastestSplitMs[units];
  const speed = createSpeedSource(ctx.sensor);
  const wake = createWakeLock();
  const offTrack = music.onTrack((track) => sound.setKey(track.key));

  // What happens on this ride, kept on this device so the game can be improved from it.
  const log = rideLogs.start({
    rider: rider.id, minutes: rideMinutes, pedals: speed.mode === 'test' ? 'test' : 'sensor',
    version: ctx.updater.version(), settings,
  }, Date.now(), performance.now());
  const note = (event, data) => log.note(event, performance.now(), data);
  const secondsSince = (at) => Math.round((performance.now() - at) / 100) / 10;

  // ---- on screen ----
  const panoEl = el('div', { class: 'pano' });
  const hud = createHud(units, { timeLabel: timed ? 'left to ride' : 'riding' });
  // The thin line above the road: how close the next view is (Leap and Time-lapse only).
  const frameFill = el('div', { class: 'framebar-fill' });
  const frameBar = el('div', { class: 'framebar', hidden: true, role: 'progressbar', 'aria-label': 'Progress to the next view', 'aria-valuemin': 0, 'aria-valuemax': 100 }, frameFill);
  const streetView = createRideView(maps, panoEl, settings.rideStyle, {
    lookAhead: (toTravelM) => engine.lookAhead(toTravelM),
    onProgress(info) {
      if (frameBar.hidden !== !info) frameBar.hidden = !info;
      if (info) frameFill.style.transform = `scaleX(${Math.min(1, Math.max(0, info.frac)).toFixed(3)})`;
    },
  });
  const windMeter = createTailwindMeter();
  const roadBar = createRoadBar(travellerLevel(rider.stats.totalPoints).vehicle);
  roadBar.root.setAttribute('aria-label', 'Progress to the next question');
  const posts = config.CHOICES_START - config.CHOICES_END;
  roadBar.setPosts(Array.from({ length: posts - 1 }, (_, i) => (i + 1) / posts));   // the last one is the flag

  const scoreLabel = el('span', { class: 'info-score' }, '0');
  const streakLabel = el('span', { class: 'info-streak' });
  const placeLabel = el('span', { class: 'info-place' });
  const infoPanel = el('div', { class: 'panel info' }, el('div', { class: 'info-row' }, streakLabel, scoreLabel, el('span', { class: 'info-unit' }, 'points')), placeLabel);
  const pauseBtn = el('button', { type: 'button', class: 'btn icon-btn pause-btn', 'aria-label': 'Pause ride', onclick: () => pause() }, icon('pause'));
  const turnsEl = el('div', { class: 'turns', role: 'group', 'aria-label': 'Choose a way to go' });
  const hintText = el('span', {});
  const hintBtn = el('button', { type: 'button', class: 'btn', hidden: true, onclick: () => speed.useTestPedals() }, 'Ride without the sensor');
  const hintEl = el('div', { class: 'hint', hidden: true, role: 'status' }, el('div', { class: 'panel' }, hintText), hintBtn);
  const actionTitle = el('span', { class: 'action-title' });
  const actionSub = el('span', { class: 'action-sub' });
  const actionBtn = el('button', { type: 'button', class: 'btn action-btn primary', hidden: true, onclick: () => act() }, actionTitle, actionSub);
  const card = createClueCard();
  const testPanel = createSimulatorPanel(speed.testPedals, units);
  const sprint = createSprintPanel({
    enabled: settings.sprints, targetMps: settings.sprintTargetMps, units, sound,
    onWon(points) { game.addBonus(points); confetti(root, { pieces: 50 }); },
  });
  const overlay = createTourOverlay({
    units,
    onPick: (code) => game.submitGuess(code),
    onFly: (how = {}) => { flewByHand = true; flyOn(how); },
    onStay: () => game.stay(),
    onHome: () => nav.home(),
    onRideAgain: () => nav.ride(rideMinutes),
    map: createWorldMap(countries),
    centreOf: countries.centreOf,
    factOf: (code) => facts[code].fact,
  });
  const flight = createFlight();
  const pauseMenu = createPauseMenu({
    profiles,
    onResume: () => resume(),
    onEnd: () => { paused = false; pauseMenu.hide(); game.finish(); },
    onSetting(key, value) {
      note('setting', { key, value });
      settings[key] = value;
      if (key === 'rideStyle') streetView.setStyle(value);
      else if (key === 'travelMultiplier') engine.setMultiplier(value);
      else if (key === 'music') music.setLevel(value);
      else if (key === 'sound') { sound.setMuted(!value); sound.play('drop'); }
    },
  });
  const rideUi = el('div', { class: 'ride-ui' },
    el('div', { class: 'topleft' }, hud.root, windMeter.root), el('div', { class: 'topright' }, infoPanel, pauseBtn),
    el('div', { class: 'topmid' }, sprint.root, card.root),
    turnsEl, hintEl, actionBtn, testPanel.root, frameBar, roadBar.root);
  const root = el('div', { class: 'screen ride' }, panoEl, rideUi, overlay.root, flight.root, pauseMenu.root);

  // ---- state ----
  let destroyed = false;
  let flying = false;            // finding the next place, or on the way there
  let paused = false;
  let rescuing = false;          // the road ran out and another is being found
  let road = null;               // latest ride engine state
  let snapNext = true;
  let tour = game.getState();
  let latestSpeed = 0;
  let latestSpeedAt = -Infinity;
  let zeroSince = performance.now();
  let countdown = 0;             // timer that flies her on after an answer
  let phaseAt = 0;               // when the question or its answer came up
  let flewByHand = false;        // she tapped a button rather than letting it fill
  let lastCall = false;          // the postcard on screen was the ride's last, so leaving it ends the ride
  let boarding = null;           // the journey she chose for the next flight
  let riddenM = 0;               // up to here the tailwind has been fed
  let calmTimer = 0;             // drops the tailwind again
  let shownTurns = '';
  let shownInfo = '';
  let shownAction = '';
  let finished = false;
  let barFrameId = 0;

  const speedNow = () => (performance.now() - latestSpeedAt < STALE_SPEED_MS ? latestSpeed : 0);
  const onRoad = () => tour.phase === 'riding' || tour.phase === 'staying';
  const rolling = () => onRoad() && !flying && !paused && !rescuing;

  /** The picture and the road move only while she is on the road; the meter always runs, but for a pause. */
  function holdRoad(on) {
    if (on) engine.pause(); else engine.resume();
    streetView.setPaused(on);
  }

  // ---- turn arrows ----
  function renderTurns() {
    const opts = road && road.turnOptions.length > 1 && rolling() ? road.turnOptions : [];
    const key = opts.map((o) => `${o.id}:${Math.round(o.relative)}:${road.chosenTurnId === o.id}`).join('|');
    if (key === shownTurns) return;
    shownTurns = key;
    clear(turnsEl);
    for (const o of opts) {
      const chosen = road.chosenTurnId === o.id;
      const arrow = el('span', { class: 'turn-arrow', style: `transform: rotate(${Math.round(o.relative)}deg)` });
      arrow.innerHTML = ARROW_SVG;
      turnsEl.append(el('button', {
        type: 'button', class: `btn turn${chosen ? ' is-chosen' : ''}`, 'aria-pressed': String(chosen), 'aria-label': turnLabel(o.relative),
        onclick: () => { note('turn', { to: Math.round(o.relative) }); engine.chooseTurn(o.id); },
      }, arrow));
    }
  }

  // ---- score, place and the action button ----
  function renderInfo() {
    const streak = tour.streak >= 2 ? `🔥 ${tour.streak}` : '';
    let place = '';
    if (tour.phase === 'staying' && tour.answer) place = `${flagOf(tour.answer.code)} ${tour.answer.name}`;
    else if (tour.timeUp && tour.phase !== 'finished') place = 'Last country!';
    else if (tour.golden) place = 'Golden stop: double points';
    else if (tour.legIndex >= 0) place = `Country ${tour.legIndex + 1}`;
    const key = `${tour.score}|${streak}|${place}|${tour.golden}`;
    if (key === shownInfo) return;
    shownInfo = key;
    scoreLabel.textContent = formatWhole(tour.score);
    if (streak && streak !== streakLabel.textContent) bump(streakLabel);
    streakLabel.textContent = streak;
    placeLabel.textContent = place;
    infoPanel.classList.toggle('is-golden', !!tour.golden);
    roadBar.setGolden(!!tour.golden);
  }
  function renderAction() {
    const staying = tour.phase === 'staying';
    const title = staying ? 'Fly on ✈' : 'I know it!';
    const sub = staying ? 'to a new country' : `${formatWhole(tour.pointsNow)} points`;
    const key = `${onRoad()}|${title}|${sub}`;
    if (key === shownAction) return;
    shownAction = key;
    actionBtn.hidden = !onRoad();
    actionTitle.textContent = title;
    actionSub.textContent = sub;
    actionBtn.setAttribute('aria-label', `${title} ${sub}`);
  }
  function act() {
    if (!onRoad() || flying || paused) return;
    if (tour.phase === 'staying') { flewByHand = true; flyOn(); } else game.guessNow();
  }
  /** Leaves for the next country: anywhere, or on a journey she picked. */
  function flyOn({ offer = null, encore = false } = {}) {
    boarding = offer && offer.journey;
    // The clock may have run out while she read the postcard: the flight it offered still goes.
    game.flyOn({ encore: encore || !lastCall, ticket: offer && { journey: offer.journey.id, among: offer.open, region: offer.journey.codes } });
  }

  // ---- the tailwind ----
  function feedTailwind(pedalledM, v) {
    const metres = pedalledM - riddenM;
    riddenM = pedalledM;
    if (!rolling() || !tailwind.ride(metres, v)) { windMeter.update(tailwind.level()); return; }
    windMeter.update(tailwind.level());
    windMeter.gust();
    sound.play('tailwind');
    music.setLift(true);
    clearTimeout(calmTimer);
    calmTimer = setTimeout(() => music.setLift(false), config.TAILWIND_MS);
    const clue = game.giveClue();
    note('tailwind', { clue });
    if (clue) return;   // the clue card says so
    game.addBonus(config.TAILWIND_POINTS);
    card.show({ icon: '💨', title: 'Tailwind!', text: `+${config.TAILWIND_POINTS} points`, ms: 5000 });
  }

  /** One line in the middle of the road when she needs to know why nothing is moving. */
  function renderHint() {
    const now = performance.now();
    const still = zeroSince !== null ? now - zeroSince : 0;
    let text = '';
    if (rolling()) {
      if (road && road.offline) text = 'Waiting for the internet…';
      else if (speed.mode === 'waiting') text = 'Turn the pedals to wake the bike';
      else if (still > IDLE_HINT_MS) text = tour.legIndex === 0 && tour.pedalledM < 5 ? 'Start pedalling!' : 'Keep pedalling to move on';
    }
    if (hintText.textContent !== text) hintText.textContent = text;
    hintEl.hidden = !text;
    hintBtn.hidden = !(speed.mode === 'waiting' && still > NO_SENSOR_MS);
  }

  // ---- a mile or kilometre done ----
  function showSplit(s) {
    const fastest = bestSplitMs != null && s.ms > 0 && s.ms < bestSplitMs;
    if (s.ms > 0 && (bestSplitMs == null || s.ms < bestSplitMs)) bestSplitMs = s.ms;
    card.show({
      icon: '🚩', title: `${units === 'mi' ? 'Mile' : 'Kilometre'} ${s.index + 1} done!`,
      text: `${formatDuration(s.ms)}${fastest ? ', your fastest yet' : ''}`, ms: 5000, importance: 0,
    });
    sound.play('split');
  }

  // ---- the clock: ten times a second ----
  // Speed readings arrive a few times a second. Ticking in between with the
  // latest one notices an arrival sooner; a source that goes quiet counts as stopped.
  function tick() {
    const now = performance.now();
    const v = speedNow();
    if (paused || finished) return;
    engine.tick(v, now).catch(() => {});
    const t = meter.tick(v, now);
    for (const s of splits.update(t.pedalledM, t.elapsedMs)) showSplit(s);
    if (rolling()) log.ride(v, now, false);
    music.setEnergy(v / BRISK_MPS);
    game.update(t);
    if (finished) return;
    feedTailwind(t.pedalledM, v);
    sprint.update({ ...t, canSprint: rolling() });
    hud.update({ speedMps: v, distanceM: t.pedalledM, elapsedMs: timed ? Math.max(0, rideMinutes * 60000 - t.elapsedMs) : t.elapsedMs });
    renderHint();
  }

  // ---- the road bar, every frame ----
  function barFrame() {
    barFrameId = requestAnimationFrame(barFrame);
    const v = speedNow();
    const t = meter.totals();
    // The meter ticks ten times a second: carry on at the same speed in between.
    const ahead = paused ? 0 : Math.min(config.PREDICT_MAX_MS, performance.now() - tickedAt) / 1000;
    const pedalledM = t.pedalledM + v * ahead;
    let frac = 0;
    if (tour.phase === 'riding') frac = (tour.legProgressM + Math.max(0, pedalledM - tour.pedalledM)) / tour.legLengthM;
    else if (tour.phase !== 'travelling') frac = 1;
    roadBar.update({ frac, pedalledM, moving: v > 0.05 && !paused });
  }
  let tickedAt = 0;

  // ---- the road ----
  const offEngine = engine.onState((state) => {
    road = state;
    const snap = snapNext;
    snapNext = false;
    streetView.show(state, { snap });
    if (state.moved) log.ride(speedNow(), performance.now(), true);
    renderTurns();
    if (state.sinceNewM > config.LOST_ROAD_M && rolling()) findAnotherRoad();
  });

  function startRoad(pano) {
    snapNext = true;
    engine.begin(pano);
    holdRoad(true);
  }
  /** Resolves once the picture on screen is fit to look at. */
  async function untilSharp() {
    const from = performance.now();
    let askedAt = from;
    while (!destroyed && !finished && !streetView.isSharp()) {
      const now = performance.now();
      if (now - from > SLOW_PICTURE_MS) flight.trouble(SLOW_TEXT, () => game.finish());
      if (now - askedAt > NO_PICTURE_MS) {
        askedAt = now;
        note('nopicture', { pano: road && road.pano ? road.pano.id : null });
        const drop = await game.moveOn().catch(() => null);
        if (drop && !destroyed && !finished) { tutor.visited(drop.place); startRoad(drop.pano); }
      }
      await sleep(50);
    }
  }

  /** Flies to the next country: behind the plane, finds a road and waits for its picture. */
  async function flyToNext() {
    if (flying || destroyed) return;
    flying = true;
    const from = performance.now();
    holdRoad(true);
    renderTurns();
    card.hide();
    if (boarding) flight.show(`${boarding.icon} ${boarding.name}`, boarding.line);
    else flight.show(tour.legIndex < 0 ? 'Taking off…' : 'Off to a new country…');
    for (let tries = 1; ; tries++) {
      let drop = null;
      try {
        drop = await game.startLeg();
      } catch (e) {
        if (destroyed || finished) return;
        note('noroad', { wait: secondsSince(from) });
        flight.trouble(SLOW_TEXT, tries > 1 ? () => game.finish() : null);
        await sleep(RETRY_DROP_MS);
        if (destroyed || finished) return;
        continue;
      }
      if (destroyed || finished || !drop) return;
      tutor.visited(drop.place);
      startRoad(drop.pano);
      await untilSharp();
      await sleep(Math.max(0, config.FLIGHT_MS - (performance.now() - from)));
      if (destroyed || finished) return;
      note('road', { wait: secondsSince(from), country: drop.country.code, place: drop.place, pano: drop.pano.id, ...(tour.golden && { golden: tour.golden }) });
      break;
    }
    flying = false;
    log.rolling(performance.now());
    zeroSince = speedNow() > 0.05 ? null : performance.now();
    if (onRoad() && !paused) holdRoad(false);
    flight.hide();
    if (tour.golden) sayGolden();
    else if (tour.legIndex === 0) card.show({ icon: '🌍', text: 'Which country is this? Clues are on the way.', ms: 7000 });
  }

  function sayGolden() {
    const [title, text] = {
      welcome: ['Welcome back!', 'Your first stop today is golden: double points.'],
      luck: ['Golden stop!', 'Everything here is worth double.'],
      finale: ['Your last country', 'Make it count: it is worth double.'],
    }[tour.golden];
    card.show({ icon: '🌟', title, text, ms: 7000, importance: 2 });
    sound.play('golden');
  }

  /** The road ran out, or only goes round in circles: carry on somewhere else in the same country. */
  async function findAnotherRoad() {
    rescuing = true;
    note('lostroad', { pano: road.pano.id });
    holdRoad(true);
    flight.show('The road ends here', 'Hopping over to another one…');
    const from = performance.now();
    try {
      const drop = await game.moveOn();
      if (destroyed || finished) return;
      if (drop) {
        tutor.visited(drop.place);
        startRoad(drop.pano);
        await untilSharp();
      }
      await sleep(Math.max(0, config.FLIGHT_MS - (performance.now() - from)));
    } catch (e) { startRoad(road.pano); }   // none found: ride this one again
    rescuing = false;
    if (destroyed || finished) return;
    log.rolling(performance.now());
    if (onRoad() && !paused) holdRoad(false);
    flight.hide();
  }

  // ---- after an answer ----
  function stopCountdown() {
    clearInterval(countdown);
    countdown = 0;
  }
  function startCountdown() {
    stopCountdown();
    const wait = createFlyOn({ countdownS: config.FLY_ON_COUNTDOWN_S, pedalM: config.FLY_ON_PEDAL_M });
    let last = performance.now();
    countdown = setInterval(() => {
      const now = performance.now();
      const f = wait.tick(paused ? 0 : now - last, speedNow());
      last = now;
      if (f.done) { stopCountdown(); flyOn(); } else overlay.setCountdown(f.frac);
    }, 100);
  }

  // ---- the end ----
  function rideSoFar() {
    return {
      minutes: rideMinutes, score: tour.score, distanceM: tour.pedalledM, elapsedMs: tour.elapsedMs,
      bestStreak: tour.bestStreak, results: tour.results, splits: splits.getSplits(), splitUnit: units, learning: tutor.learning(),
    };
  }
  const keepRide = () => { if (!finished && tour.legIndex >= 0) keeper.keep(rider.id, rideSoFar(), Date.now()); };

  function finishRide() {
    finished = true;
    stopCountdown();
    holdRoad(true);
    speed.stop();
    wake.stop();
    pauseMenu.hide();
    flight.hide();
    rideUi.hidden = true;
    note('end', { how: tour.timeUp ? 'clock' : 'quit', score: tour.score, m: Math.round(tour.pedalledM) });
    const { profile, news } = keeper.finish(rider.id, rideSoFar(), Date.now());
    sound.play('finish');
    if (news && news.isNewHighScore) sound.play('record');
    const now = Date.now();
    const week = weekProgress(profile.rides.map((r) => r.at), now, profile.settings.weeklyGoal, { tzOffsetMin: -new Date(now).getTimezoneOffset() });
    overlay.showResults({ state: tour, news, goal: nextGoal(profile, countries, week) });
  }

  // ---- the game ----
  const offGame = game.onState((st) => {
    const before = tour;
    tour = st;
    renderInfo();
    renderAction();
    if (st.phase === 'riding' && before.phase === 'riding') {
      if (st.clues.length > before.clues.length) {
        const clue = st.clues[st.clues.length - 1];
        const byWind = clue.icon === '💨';
        card.show({ icon: clue.icon, title: byWind ? 'Tailwind! A bonus clue' : 'Clue', text: clue.text, ms: config.CLUE_MS, importance: 2 });
        if (!byWind) sound.play('clue');
        bump(actionBtn);
      }
      if (st.golden && !before.golden && !flying) sayGolden();   // while flying, it is said on landing
    }
    if (st.phase === 'question' && before.phase === 'question' && st.struck.length > before.struck.length) {
      note('missed', { said: st.struck[st.struck.length - 1] });
      sound.play('wrong');
      overlay.showQuestion(st);
    }
    if (st.phase !== before.phase) enter(st, before);
    renderHint();
  });

  function enter(st, before) {
    stopCountdown();
    root.setAttribute('data-phase', st.phase);
    music.setScene(st.phase === 'question' ? 'question' : st.phase === 'finished' ? 'results' : 'ride');
    if (st.phase === 'question') {
      if (st.legProgressM >= st.legLengthM) { roadBar.pop(); sound.play('flag'); }   // she reached the flag
      note('question', { early: st.legProgressM < st.legLengthM, choices: st.choices.length, m: Math.round(st.legProgressM), level: tutor.level() });
      phaseAt = performance.now();
      holdRoad(true);
      renderTurns();
      card.hide();
      overlay.showQuestion(st);
      // Find the next country and load its picture out of sight, ready for when she flies.
      game.prepareLeg().then((pano) => { if (pano && !destroyed && (tour.phase === 'question' || tour.phase === 'reveal')) streetView.preload(pano); });
    } else if (st.phase === 'reveal') {
      const result = st.results[st.results.length - 1];
      const { code } = st.answer;
      note('answer', { right: st.correct, tries: result.tries, was: code, said: st.guess.code, think: secondsSince(phaseAt), points: st.lastPoints });
      phaseAt = performance.now();
      flewByHand = false;
      lastCall = st.timeUp;
      const remembered = st.correct && result.tries === 1 && tutor.wasMissed(code);
      tutor.learn({ ...result, early: result.legM < st.legLengthM });
      if (st.correct) timesRight[code] = countRight(code) + 1;
      const newStamp = st.correct && countRight(code) === 1;
      const newGold = st.correct && countRight(code) === GOLD_COUNT;
      const progress = journeyProgress(countRight).find((p) => p.journey === journeyOf(code));
      const journeyDone = newStamp && progress.gold;
      const offers = st.timeUp ? [] : offerJourneys({ timesRight: countRight, used: st.results.map((r) => r.answer.code), weigh: tutor.weigh, rng: Math.random });
      sound.play(!st.correct ? 'reveal' : journeyDone ? 'journey' : newStamp || newGold ? 'stamp' : st.multiplier > before.multiplier ? 'streak' : 'correct');
      overlay.showReveal(st, { newStamp, newGold, remembered, progress, finished: journeyDone, offers });
      if (journeyDone) game.addBonus(JOURNEY_BONUS);
      keepRide();
      startCountdown();
    } else if (st.phase === 'travelling') {
      note('fly', { ...(before.phase === 'staying' ? { from: 'stay' } : { after: secondsSince(phaseAt), tapped: flewByHand }), ...(boarding && { ticket: boarding.id }) });
      sound.play('fly');
      music.nextTrack();
      overlay.hide();
      flyToNext();
    } else if (st.phase === 'staying') {
      note('stay', { after: secondsSince(phaseAt) });
      log.rolling(performance.now());
      overlay.hide();
      holdRoad(false);
    } else if (st.phase === 'finished') {
      finishRide();
    }
  }

  // ---- pause ----
  function pause() {
    if (paused || finished) return;
    note('pause');
    paused = true;
    meter.pause();
    holdRoad(true);
    music.pause();
    keepRide();
    const seen = tour.results.length;
    pauseMenu.show(`${formatDistance(tour.pedalledM, units)} ${distanceWord(units)} so far${seen ? ` · ${count(seen, 'country', 'countries')}` : ''}`);
    renderHint();
  }
  function resume() {
    if (!paused) return;
    note('resume');
    paused = false;
    log.rolling(performance.now());
    pauseMenu.hide();
    if (onRoad() && !rescuing && !flying) holdRoad(false);
    music.play();
    renderHint();
  }
  // The app was left, or the screen went off: stop the clock and the music.
  const onVisibility = () => { if (document.visibilityState === 'hidden') { keepRide(); pause(); } };

  // ---- speed ----
  const offSpeed = speed.onSpeed((v) => {
    latestSpeed = v;
    latestSpeedAt = performance.now();
    if (v > 0.05) zeroSince = null;
    else if (zeroSince === null) zeroSince = latestSpeedAt;
  });
  const showMode = () => { testPanel.root.hidden = speed.mode !== 'test'; };
  const offMode = speed.onModeChange((mode) => { note('pedals', { mode }); showMode(); renderHint(); });
  showMode();

  // Wait a tick so the element is in the document before the panorama measures it.
  const startTimer = setTimeout(() => {
    wake.start();
    speed.start();
    music.setScene('ride');
    music.play();
    renderInfo();
    barFrameId = requestAnimationFrame(barFrame);
    flyToNext();
  }, 0);
  const ticker = setInterval(() => { tick(); tickedAt = performance.now(); }, config.ENGINE_TICK_MS);
  const keepTimer = setInterval(keepRide, KEEP_EVERY_MS);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', keepRide);

  return {
    el: root,
    /** The Android back button: pause, or carry on if already paused; home from the results. */
    back() { if (finished) nav.home(); else if (paused) resume(); else pause(); },
    destroy() {
      if (!finished) note('left');   // the screen was closed with the ride still going
      destroyed = true;
      clearTimeout(startTimer);
      clearInterval(ticker);
      clearInterval(keepTimer);
      stopCountdown();
      clearTimeout(calmTimer);
      music.setLift(false);
      cancelAnimationFrame(barFrameId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', keepRide);
      for (const off of [offSpeed, offMode, offTrack, offEngine, offGame]) off();
      sprint.destroy();
      card.destroy();
      speed.stop();
      testPanel.destroy();
      music.pause();
      wake.stop();
      streetView.destroy();
    },
  };
}
