// The ride: World Tour played on the road. This screen joins the ride engine
// (movement), the tour game (legs, questions, score) and the ride view (the picture).
import { createRideEngine } from '../core/rideEngine.js';
import { createDropper } from '../core/dropper.js';
import { createTourGame } from '../core/tourGame.js';
import { tourConfig } from '../core/settings.js';
import { recordRide } from '../core/rideRecord.js';
import { createFlyOn } from '../core/flyOn.js';
import { createSplitTracker, splitLengthFor } from '../core/splits.js';
import { createSprintPlanner, SPRINT_DEFAULTS } from '../core/sprint.js';
import { formatDuration, formatSpeed, speedUnitLabel } from './format.js';
import { el, button, clear } from './dom.js';
import { createRideView } from './rideView.js';
import { createRoadBar } from './roadBar.js';
import { createHud } from './hud.js';
import { createSpeedSource } from './speed.js';
import { createSimulatorPanel } from './simulatorPanel.js';
import { createTourOverlay, flagOf, points } from './tourOverlay.js';
import { createWakeLock } from './wakeLock.js';
import { createWorldMap } from './worldMap.js';
import { SETTINGS } from '../core/settings.js';
import { createSettingRow } from './settingRow.js';
import { icon } from './icons.js';
import { confetti } from './confetti.js';

const IDLE_HINT_MS = 3000;
const STALE_SPEED_MS = 1500;   // a source should emit at least once a second
const ARROW_SVG = '<svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true" focusable="false"><path d="M12 3 L20 13 H14.5 V21 H9.5 V13 H4 Z" fill="currentColor"/></svg>';

function turnLabel(rel) {
  const a = Math.abs(rel);
  if (a < 25) return 'Straight on';
  const side = rel < 0 ? 'left' : 'right';
  return a < 60 ? `Bear ${side}` : `Turn ${side}`;
}

/** A full-screen layer that can be shown with content and hidden again. */
function layer(extraClass = '') {
  const panel = el('div', { class: 'panel overlay-panel' });
  const root = el('div', { class: `overlay ${extraClass}`.trim(), hidden: true }, panel);
  return {
    root,
    show(...children) { clear(panel); panel.append(...children); root.hidden = false; },
    hide() { root.hidden = true; },
  };
}

/**
 * @param {Object} ctx  {maps, provider, countries, profiles, config, sound}
 * @param {number} rideMinutes  length of the ride; 0 = no limit
 * @param {{home: () => void, ride: (minutes: number) => void}} nav
 */
export function createRideScreen(ctx, rideMinutes, nav) {
  const { maps, provider, countries, profiles, config, sound, music, rideLogs } = ctx;
  sound.unlock();   // this screen opens from a tap, so sound is allowed from here on
  // The rider's settings as the ride begins. Changes made in the pause menu are saved as they happen.
  const settings = profiles.settings();
  const units = settings.units;
  const rules = { ...config, ...tourConfig(settings) };
  const timed = rideMinutes > 0;

  const engine = createRideEngine({ provider });
  const multipliers = config.TRAVEL_MULTIPLIERS && config.TRAVEL_MULTIPLIERS.length ? config.TRAVEL_MULTIPLIERS : [1];
  let multiplier = multipliers.includes(settings.travelMultiplier) ? settings.travelMultiplier : multipliers[0];
  let rideStyle = settings.rideStyle;
  engine.setMultiplier(multiplier);
  const dropper = createDropper({ provider, countries, rng: Math.random, places: ctx.places, config });
  const game = createTourGame({ dropper, countries, rng: Math.random, rideMinutes, config: rules });
  const splits = createSplitTracker({ splitLengthM: splitLengthFor(units) });
  // What she already has, so the ride can call out a first stamp or a fastest mile as it happens.
  const riderBefore = profiles.active();
  const stamped = new Set(Object.keys(riderBefore.passport));
  let bestSplitMs = riderBefore.bests.fastestSplitMs[units];
  // For trying sprints out without waiting minutes for one: add ?sprintGapS=5 to the address.
  const devGapS = parseFloat(new URLSearchParams(location.search).get('sprintGapS'));
  const sprintTiming = devGapS > 0 ? { gapMinMs: devGapS * 1000, gapMaxMs: devGapS * 1000 } : {};
  const sprint = createSprintPlanner({
    rng: Math.random, enabled: !!settings.sprints, config: { ...sprintTiming, targetMps: settings.sprintTargetMps },
  });
  const speed = createSpeedSource(ctx.sensor);
  const wake = createWakeLock();
  // What happens on this ride, kept on this device so the game can be improved from it.
  const log = rideLogs.start({
    rider: riderBefore.id, minutes: rideMinutes, pedals: speed.isSimulated ? 'test' : 'sensor',
    version: ctx.updater ? ctx.updater.version() : '', settings,
  }, Date.now(), performance.now());
  const note = (event, data) => log.note(event, performance.now(), data);
  const secondsSince = (at) => Math.round((performance.now() - at) / 100) / 10;
  let waitFrom = 0;       // when the search for the next road began
  let phaseAt = 0;        // when the question or its answer came up
  let flewByHand = false; // she tapped "Fly on" rather than letting the countdown run out

  // ---- DOM ----
  const panoEl = el('div', { class: 'pano' });
  const hud = createHud(units, { timeLabel: timed ? 'Time left' : 'Time' });
  // The thin slider above the road: how close the next view is (Leap and Time-lapse only).
  const frameFill = el('div', { class: 'framebar-fill' });
  const frameKnob = el('div', { class: 'framebar-knob' }, icon('eye'));
  const frameBar = el('div', { class: 'framebar', hidden: true, role: 'progressbar', 'aria-label': 'Progress to the next view', 'aria-valuemin': 0, 'aria-valuemax': 100 },
    frameFill, el('div', { class: 'framebar-track' }, frameKnob));
  let frameShown = false;
  let framePct = -1;
  const streetView = createRideView(maps, panoEl, rideStyle, {
    lookAhead: (toTravelM) => engine.lookAhead(toTravelM),
    onProgress(info) {
      const on = !!info;
      if (on !== frameShown) { frameShown = on; frameBar.hidden = !on; }
      if (!on) return;
      const f = Math.min(1, Math.max(0, info.frac));
      frameFill.style.transform = `scaleX(${f.toFixed(4)})`;
      frameKnob.parentNode.style.transform = `translateX(${(f * 100).toFixed(2)}%)`;
      const pct = Math.round(f * 100);
      if (pct !== framePct) { framePct = pct; frameBar.setAttribute('aria-valuenow', String(pct)); }
    },
    onArrive() {
      frameBar.classList.remove('is-pop');
      void frameBar.offsetWidth;
      frameBar.classList.add('is-pop');
    },
  });
  // The road bar is the leg: the rider pedals towards the flag, and the flag is the question.
  const roadBar = createRoadBar();
  roadBar.root.setAttribute('aria-label', 'Progress to the next question');
  // A post on the road wherever a wrong choice drops away (the last one is the flag itself).
  const dropsPerLeg = Math.max(0, rules.CHOICES_START - rules.CHOICES_END);
  roadBar.setMarks(Array.from({ length: Math.max(0, dropsPerLeg - 1) }, (_, i) => (i + 1) / dropsPerLeg));

  const pauseBtn = el('button', { type: 'button', class: 'btn icon-btn pause-btn', 'aria-label': 'Pause ride', onclick: () => pause() }, icon('pause'));
  const scoreLabel = el('span', { class: 'info-score' });
  const streakLabel = el('span', { class: 'info-streak' });
  const placeLabel = el('span', { class: 'info-place' });
  const infoPanel = el('div', { class: 'panel info' }, el('div', { class: 'info-row' }, scoreLabel, streakLabel), placeLabel);
  const turnsEl = el('div', { class: 'turns', role: 'group', 'aria-label': 'Choose a way to go' });
  const hintEl = el('div', { class: 'panel hint', hidden: true, role: 'status' }, 'Start pedalling');
  const actionTitle = el('span', { class: 'action-title' });
  const actionSub = el('span', { class: 'action-sub' });
  const actionBtn = el('button', { type: 'button', class: 'btn action-btn primary', onclick: () => act() }, actionTitle, actionSub);
  const simPanel = speed.isSimulated ? createSimulatorPanel(speed.source, units) : null;
  const toastEl = el('div', { class: 'panel toast', hidden: true, role: 'status' });
  const sprintTitle = el('span', { class: 'sprint-title' });
  const sprintSub = el('span', { class: 'sprint-sub' });
  const sprintFill = el('div', { class: 'sprint-fill' });
  const sprintEl = el('div', { class: 'panel sprint', hidden: true, role: 'status' }, sprintTitle, sprintSub, el('div', { class: 'sprint-bar' }, sprintFill));

  const busyLayer = layer('overlay-soft');
  const pauseLayer = layer('overlay-dim');
  const overlay = createTourOverlay({
    units,
    onPick: (code) => game.submitGuess(code),
    onFly: () => { flewByHand = true; game.flyOn(); },
    onStay: () => game.stay(),
    onHome: () => nav.home(),
    onRideAgain: () => nav.ride(rideMinutes),
    map: createWorldMap(countries),
  });

  const root = el('div', { class: 'screen ride has-roadbar' },
    panoEl,
    el('div', { class: 'ride-ui' },
      el('div', { class: 'topleft' }, hud.root), el('div', { class: 'topright' }, infoPanel, pauseBtn),
      turnsEl, hintEl, actionBtn, simPanel && simPanel.root, frameBar, roadBar.root,
      el('div', { class: 'topmid' }, sprintEl, toastEl)),
    overlay.root, pauseLayer.root, busyLayer.root);

  // ---- state ----
  let destroyed = false;
  let busy = false;              // finding the next place
  let paused = false;
  let lastState = null;          // latest ride engine state
  let lastStateAt = 0;
  let snapNext = true;
  let banked = { m: 0, ms: 0 };  // totals from the roads before this one
  let tour = game.getState();
  let lastPhase = tour.phase;
  let zeroSince = null;
  let turnsKey = '';
  let actionKey = '';
  let infoKey = '';
  let recorded = false;
  let news = null;               // what the finished ride added to her records
  let countdownTimer = 0;
  let barRaf = 0;
  let toastTimer = 0;
  let sprintPhase = 'idle';

  /** Distance really pedalled and time spent riding, over the whole ride. */
  const totals = () => ({
    m: banked.m + (lastState ? lastState.distanceM : 0),
    ms: banked.ms + (lastState ? lastState.elapsedMs : 0),
  });
  const onRoad = () => tour.phase === 'riding' || tour.phase === 'staying';
  const canAct = () => onRoad() && !busy && !paused;

  // Pausing the engine also freezes the view's motion.
  function pauseEngine() { engine.pause(); streetView.setPaused(true); }
  function resumeEngine() { engine.resume(); streetView.setPaused(false); }

  // ---- hint ----
  function updateHint(now = performance.now()) {
    const idle = zeroSince !== null && now - zeroSince > IDLE_HINT_MS;
    hintEl.hidden = !(idle && canAct());
  }

  // ---- turn arrows ----
  function updateTurns(state) {
    const opts = state.turnOptions.length > 1 ? state.turnOptions : [];
    const key = opts.map((o) => o.id).join('|');
    if (key !== turnsKey) {
      turnsKey = key;
      clear(turnsEl);
      for (const o of opts) {
        const arrow = el('span', { class: 'turn-arrow' });
        arrow.innerHTML = ARROW_SVG;
        turnsEl.append(el('button', {
          type: 'button', class: 'btn turn', 'data-id': o.id,
          onclick: () => { note('turn', { to: Math.round(o.relative) }); engine.chooseTurn(o.id); },
        }, arrow, el('span', { class: 'turn-label' })));
      }
    }
    for (const b of turnsEl.children) {
      const o = opts.find((x) => x.id === b.dataset.id);
      if (!o) continue;
      const chosen = state.chosenTurnId === o.id;
      const label = turnLabel(o.relative);
      b.classList.toggle('is-chosen', chosen);
      b.setAttribute('aria-pressed', String(chosen));
      b.setAttribute('aria-label', label);
      b.firstChild.style.transform = `rotate(${Math.round(o.relative)}deg)`;
      b.lastChild.textContent = (chosen ? '✓ ' : '') + label;
    }
  }

  // ---- score, place and the action button ----
  function renderInfo() {
    const streak = tour.streak >= 2 ? `🔥 ${tour.streak}${tour.multiplier > 1 ? ` · ×${tour.multiplier}` : ''}` : '';
    let place = '';
    if (tour.phase === 'staying' && tour.answer) place = `${flagOf(tour.answer.code)} ${tour.answer.name}`;
    else if (tour.timeUp && tour.phase !== 'finished') place = "Time's up: last one!";
    else if (tour.legIndex >= 0) place = `Country ${tour.legIndex + 1}`;
    const key = `${tour.score}|${streak}|${place}`;
    if (key === infoKey) return;
    infoKey = key;
    scoreLabel.textContent = `Score ${points(tour.score)}`;
    if (streak !== streakLabel.textContent) bump(streakLabel);
    streakLabel.textContent = streak;
    placeLabel.textContent = place;
  }

  /** A quick pulse to draw the eye to something that just changed. */
  function bump(node) {
    node.classList.remove('is-bump');
    void node.offsetWidth;
    node.classList.add('is-bump');
  }

  function renderAction() {
    const staying = tour.phase === 'staying';
    const title = staying ? 'Fly on ✈' : 'I know it!';
    const sub = staying ? 'to a new country' : `${tour.choices.length} choices · ${points(tour.pointsNow)} pts`;
    const show = onRoad();
    const key = `${show}|${title}|${sub}`;
    if (key === actionKey) return;
    actionKey = key;
    actionBtn.hidden = !show;
    actionTitle.textContent = title;
    actionSub.textContent = sub;
    actionBtn.setAttribute('aria-label', `${title} ${sub}`);
  }

  function act() {
    if (!canAct()) return;
    if (tour.phase === 'staying') game.flyOn();
    else game.guessNow();
  }

  function renderHud() {
    const t = totals();
    const timeMs = timed ? Math.max(0, rideMinutes * 60000 - t.ms) : t.ms;
    hud.update({ speedMps: lastState ? lastState.speedMps : 0, distanceM: t.m, elapsedMs: timeMs });
  }

  // ---- a mile or kilometre done ----
  function showSplit(s) {
    const fastest = bestSplitMs != null && s.ms > 0 && s.ms < bestSplitMs;
    if (s.ms > 0 && (bestSplitMs == null || s.ms < bestSplitMs)) bestSplitMs = s.ms;
    toastEl.textContent = `${units === 'mi' ? 'Mile' : 'Kilometre'} ${s.index + 1} · ${formatDuration(s.ms)}${fastest ? ' · your fastest yet!' : ''}`;
    toastEl.hidden = false;
    bump(toastEl);
    sound.play('split');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5000);
  }

  // ---- sprint zones ----
  const speedText = (mps) => `${formatSpeed(mps, units)} ${speedUnitLabel(units)}`;
  const offSprint = sprint.onState((s) => {
    const changed = s.phase !== sprintPhase;
    sprintPhase = s.phase;
    sprintEl.hidden = s.phase === 'idle';
    sprintEl.classList.toggle('is-won', s.phase === 'result' && s.success === true);
    if (s.phase === 'ready') {
      if (changed) { sound.play('sprint'); bump(sprintEl); }
      sprintTitle.textContent = `Sprint in ${Math.ceil(s.remainingMs / 1000)}…`;
      sprintSub.textContent = `Hold ${speedText(s.targetMps)} for +${points(SPRINT_DEFAULTS.bonusPoints)}`;
      sprintFill.style.transform = 'scaleX(0)';
    } else if (s.phase === 'sprinting') {
      sprintTitle.textContent = `Sprint! ${Math.ceil(s.remainingMs / 1000)}`;
      sprintSub.textContent = `Averaging ${speedText(s.averageMps)} · need ${speedText(s.targetMps)}`;
      sprintFill.style.transform = `scaleX(${s.progress.toFixed(3)})`;
      sprintEl.classList.toggle('is-ahead', s.averageMps >= s.targetMps);
    } else if (s.phase === 'result' && changed) {
      sprintEl.classList.remove('is-ahead');
      sprintFill.style.transform = 'scaleX(1)';
      if (s.success) {
        game.addBonus(s.bonusPoints);
        sound.play('sprintWon');
        confetti(root, { pieces: 50 });
        sprintTitle.textContent = `Sprint won! +${points(s.bonusPoints)}`;
        sprintSub.textContent = `You averaged ${speedText(s.averageMps)}`;
      } else {
        sprintTitle.textContent = 'Good effort!';
        sprintSub.textContent = `You averaged ${speedText(s.averageMps)}. No bonus this time.`;
      }
      bump(sprintEl);
    }
  });

  // ---- the road bar, every frame ----
  function barFrame() {
    barRaf = requestAnimationFrame(barFrame);
    if (!lastState) return;
    const now = performance.now();
    const moving = canAct() && lastState.speedMps > 0.05 && now - latestSpeedAt < STALE_SPEED_MS;
    // Ride states arrive a few times a second: carry on at the last speed in between.
    const aheadS = moving ? Math.min(config.PREDICT_MAX_MS, now - lastStateAt) / 1000 : 0;
    const pedalledM = totals().m + lastState.speedMps * aheadS;
    let frac = 0;
    if (tour.phase === 'riding') frac = (tour.legProgressM + Math.max(0, pedalledM - tour.pedalledM)) / tour.legLengthM;
    else if (tour.phase !== 'travelling') frac = 1;
    roadBar.update({ frac, pedalledM, moving });
  }

  // ---- engine ----
  const offEngine = engine.onState((state) => {
    lastState = state;
    lastStateAt = performance.now();
    const snap = snapNext;
    snapNext = false;
    streetView.show(state, { snap });
    updateTurns(state);
    renderHud();
    if (!busy) {
      if (onRoad() && !paused) log.ride(state.speedMps, lastStateAt, state.moved);
      const t = totals();
      for (const s of splits.update(t.m, t.ms)) showSplit(s);
      game.update({ pedalledM: t.m, elapsedMs: t.ms });
      sprint.update({ elapsedMs: t.ms, pedalledM: t.m, canSprint: onRoad() });
    }
  });

  /** Starts the engine on a new road, banking the totals from the one before. */
  function startAt(pano) {
    if (lastState) { banked.m += lastState.distanceM; banked.ms += lastState.elapsedMs; }
    lastState = null;
    snapNext = true;
    engine.begin(pano);
    paused = false;
    streetView.setPaused(false);
  }

  // ---- busy / error layers ----
  function showBusy(text) {
    busyLayer.show(el('p', { class: 'busy-text', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), text));
  }

  async function beginLeg() {
    if (busy || destroyed) return;
    busy = true;
    waitFrom = performance.now();
    pauseEngine();
    showBusy(tour.legIndex < 0 ? 'Finding a road…' : 'Flying to a new country…');
    updateHint();
    try {
      const drop = await game.startLeg();
      if (destroyed || !drop) return;
      startAt(drop.pano);
      // Keep the ride held until there is a picture to ride into.
      pauseEngine();
      while (!streetView.isSharp()) {
        await new Promise((r) => { setTimeout(r, 50); });
        if (destroyed) return;
      }
      if (tour.phase !== 'riding') { busy = false; return; }   // the ride ended meanwhile
      resumeEngine();
      log.rolling(performance.now());
      note('road', { wait: secondsSince(waitFrom), country: drop.country.code, pano: drop.pano.id });
      busyLayer.hide();
    } catch (e) {
      if (destroyed) return;
      note('noroad', { wait: secondsSince(waitFrom) });
      busyLayer.show(
        el('h2', {}, "Couldn't find a road"),
        el('p', {}, 'Please try again.'),
        el('div', { class: 'btn-row' },
          button('Try again', () => { busy = false; beginLeg(); }, { cls: 'primary' }),
          button('End ride', () => { busy = false; busyLayer.hide(); game.finish(); })),
      );
      return;   // stay busy until she picks one
    }
    busy = false;
    updateHint();
  }

  // ---- the game ----
  function stopCountdown() {
    clearInterval(countdownTimer);
    countdownTimer = 0;
  }
  function startCountdown() {
    stopCountdown();
    if (!(config.FLY_ON_COUNTDOWN_S > 0)) return;
    const flyOn = createFlyOn({ countdownS: config.FLY_ON_COUNTDOWN_S, pedalM: config.FLY_ON_PEDAL_M });
    let last = performance.now();
    const step = () => {
      const now = performance.now();
      const f = flyOn.tick(now - last, now - latestSpeedAt < STALE_SPEED_MS ? latestSpeed : 0);
      last = now;
      if (f.done) { stopCountdown(); game.flyOn(); } else overlay.setCountdown(f.secondsLeft, f.frac);
    };
    step();
    countdownTimer = setInterval(step, 100);
  }

  function finishRide(st) {
    pauseLayer.hide();
    busyLayer.hide();
    pauseEngine();
    speed.source.stop();
    wake.stop();
    if (simPanel) simPanel.root.hidden = true;
    if (!recorded) {
      recorded = true;
      note('end', { how: st.timeUp ? 'clock' : 'quit', score: st.score, m: Math.round(st.pedalledM) });
      // Save the ride to the rider's profile and find out what is new.
      profiles.updateActive((p) => {
        const r = recordRide(p, {
          minutes: rideMinutes, score: st.score, distanceM: st.pedalledM, elapsedMs: st.elapsedMs,
          bestStreak: st.bestStreak, results: st.results, splits: splits.getSplits(), splitUnit: units,
        }, countries, Date.now());
        news = r.news;
        return r.profile;
      });
      sound.play('finish');
      if (news && news.isNewHighScore) sound.play('record');
    }
    sprintEl.hidden = true;
    toastEl.hidden = true;
    overlay.showResults({ state: st, news, splits: splits.getSplits() });
  }

  const offGame = game.onState((st) => {
    const prev = lastPhase;
    const before = tour;
    tour = st;
    lastPhase = st.phase;
    renderInfo();
    renderAction();
    if (st.phase === 'riding' && prev === 'riding') {
      if (st.choices.length < before.choices.length) { sound.play('drop'); bump(actionBtn); }
      if (st.timeUp && !before.timeUp) sound.play('lastOne');
    }
    if (st.phase !== prev) {
      stopCountdown();
      music.duck(st.phase === 'question' || st.phase === 'reveal' || st.phase === 'finished');
      if (st.phase === 'question') {
        if (st.legProgressM >= st.legLengthM) { roadBar.pop(); sound.play('flag'); }   // she reached the flag
        note('question', { early: st.legProgressM < st.legLengthM, choices: st.choices.length, m: Math.round(st.legProgressM) });
        phaseAt = performance.now();
        pauseEngine();
        overlay.showQuestion(st);
        // Find the next country and load its picture out of sight, ready for when she flies.
        game.prepareLeg().then((pano) => { if (pano && !destroyed && (tour.phase === 'question' || tour.phase === 'reveal')) streetView.preload(pano); });
      } else if (st.phase === 'reveal') {
        note('answer', { right: st.correct, was: st.answer.code, said: st.guess.code, think: secondsSince(phaseAt), points: st.lastPoints });
        phaseAt = performance.now();
        flewByHand = false;
        sound.play(st.correct ? 'correct' : 'wrong');
        if (st.correct && st.multiplier > before.multiplier) setTimeout(() => sound.play('streak'), 380);
        const newStamp = st.correct && !stamped.has(st.answer.code);
        if (newStamp) { stamped.add(st.answer.code); setTimeout(() => sound.play('stamp'), 700); }
        overlay.showReveal(st, { newStamp });
        startCountdown();
      } else if (st.phase === 'travelling') {
        if (prev === 'staying') note('fly', { from: 'stay' });
        else note('fly', { after: secondsSince(phaseAt), tapped: flewByHand });
        sound.play('fly');
        bump(scoreLabel);
        overlay.hide();
        beginLeg();
      } else if (st.phase === 'staying') {
        note('stay', { after: secondsSince(phaseAt) });
        log.rolling(performance.now());
        overlay.hide();
        resumeEngine();
      } else if (st.phase === 'finished') {
        finishRide(st);
      }
    }
    updateHint();
  });

  // ---- pause / end ----
  function pause() {
    if (!canAct()) return;
    note('pause');
    paused = true;
    pauseEngine();
    music.pause();
    updateHint();
    const resumeBtn = button('Resume', resume, { cls: 'primary' });
    // The fiddly things live behind the gear: most rides never need them.
    const more = el('div', { class: 'ride-settings', hidden: true });
    const gear = el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Ride settings', 'aria-expanded': 'false',
      onclick: () => { more.hidden = !more.hidden; gear.setAttribute('aria-expanded', String(!more.hidden)); gear.classList.toggle('is-chosen', !more.hidden); if (!more.hidden) renderMore(); } }, icon('gear'));
    const apply = {
      rideStyle: (v) => { rideStyle = v; streetView.setStyle(v); },
      travelMultiplier: (v) => { multiplier = v; engine.setMultiplier(v); },
      sound: (v) => { sound.setMuted(!v); sound.play('drop'); },
      music: (v) => music.setLevel(v),
    };
    function renderMore() {
      const now = profiles.settings();
      more.replaceChildren(...SETTINGS.filter((d) => apply[d.key] && !d.soon).map((d) => createSettingRow(d, now, (value) => {
        if (!profiles.setSetting(d.key, value)) return;
        note('setting', { key: d.key, value });
        apply[d.key](value);
        renderMore();
      })));
    }
    pauseLayer.show(
      el('h2', {}, 'Paused'),
      el('div', { class: 'btn-row' }, resumeBtn, button('End ride', endRide), gear),
      more,
    );
    resumeBtn.focus({ preventScroll: true });
  }
  function resume() {
    note('resume');
    log.rolling(performance.now());
    paused = false;
    pauseLayer.hide();
    resumeEngine();
    music.play();
    updateHint();
  }
  function endRide() {
    paused = false;
    game.finish();
  }

  // ---- speed ----
  let latestSpeed = 0;
  let latestSpeedAt = -Infinity;
  const offSpeed = speed.source.onSpeed((v) => {
    const now = performance.now();
    latestSpeed = v;
    latestSpeedAt = now;
    if (v > 0.05) zeroSince = null;
    else if (zeroSince === null) zeroSince = now;
    updateHint(now);
    if (tour.phase === 'finished') return;
    engine.tick(v, now).catch(() => {});
  });
  // Readings arrive only a few times a second. Advancing the engine in between
  // with the latest one lets it notice an arrival sooner. The engine integrates
  // speed x time, so extra ticks add nothing. If the source goes quiet the timer
  // stops too, so a lost sensor does not carry the ride on at its last speed.
  const engineTimer = setInterval(() => {
    if (destroyed || tour.phase === 'finished') return;
    const now = performance.now();
    if (now - latestSpeedAt > STALE_SPEED_MS) return;
    engine.tick(latestSpeed, now).catch(() => {});
  }, config.ENGINE_TICK_MS || 100);

  // ---- start ----
  function start() {
    wake.start();
    speed.source.start();
    music.duck(false);
    music.play();
    renderInfo();
    renderAction();
    renderHud();
    barRaf = requestAnimationFrame(barFrame);
    beginLeg();
  }
  // Wait a tick so the element is in the document before the panorama measures it.
  const startTimer = setTimeout(start, 0);

  return {
    el: root,
    /** The Android back button: pause if she is riding; otherwise leave things as they are. */
    back() { pause(); },
    destroy() {
      if (!recorded) note('left');   // the screen was closed with the ride still going
      destroyed = true;
      clearTimeout(startTimer);
      clearInterval(engineTimer);
      stopCountdown();
      clearTimeout(toastTimer);
      offSprint();
      if (barRaf) cancelAnimationFrame(barRaf);
      offSpeed();
      offEngine();
      offGame();
      speed.source.stop();
      music.pause();
      if (simPanel) simPanel.destroy();
      wake.stop();
      streetView.destroy();
    },
  };
}
