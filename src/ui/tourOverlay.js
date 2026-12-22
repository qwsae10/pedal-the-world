// What comes up over the road on World Tour: the question, the postcard with
// the answer, and the end of the ride. One thing to do at a time.
import { el, button, clear, append } from './dom.js';
import { flagOf } from './flags.js';
import { formatDistance, formatDuration, distanceWord, formatWhole, count } from './format.js';
import { haversineM } from '../core/geo.js';
import { confetti } from './confetti.js';
import { createLevelBar } from './levelBar.js';
import { travellerLevel } from '../core/traveller.js';
import { JOURNEY_BONUS } from '../core/journeys.js';

const unitName = (units, n) => (units === 'mi' ? (n === '1' ? 'mile' : 'miles') : 'km');

/**
 * @param {Object} o
 * @param {string} o.units
 * @param {(code: string) => void} o.onPick
 * @param {(how?: {offer?: Object, encore?: boolean}) => void} o.onFly
 *   on to a new country (or to the results when time is up). offer: the journey she picked. encore: one more after time is up
 * @param {() => void} o.onStay       keep riding this road
 * @param {() => void} o.onHome
 * @param {() => void} o.onRideAgain
 * @param {ReturnType<import('./worldMap.js').createWorldMap>} o.map
 * @param {(code: string) => {lat: number, lng: number}} o.centreOf
 * @param {(code: string) => string} o.factOf
 */
export function createTourOverlay({ units, onPick, onFly, onStay, onHome, onRideAgain, map, centreOf, factOf }) {
  const root = el('div', { class: 'overlay tour', hidden: true });
  let flyBtn = null;

  function show(kind, ...children) {
    clear(root);
    root.className = `overlay tour ${kind}`;
    append(root, children);
    root.hidden = false;
  }
  /** One dot for every country in a journey, filled in as they are done. */
  const pips = (p) => el('span', { class: `pips${p.gold ? ' is-gold' : ''}`, 'aria-hidden': 'true' }, Array.from({ length: p.total }, (_, i) => el('i', { class: i < p.have ? 'is-done' : '' })));
  /** A flight she can choose: a journey, how far she is, and what is left. */
  function ticket(offer) {
    const { journey, have, total, gold, left } = offer;
    const news = left.length === 1 ? (gold ? 'Last gold stamp!' : 'Last stamp!') : gold ? `${have} of ${total} gold` : have ? `${have} of ${total} stamps` : 'New journey';
    return el('button', { type: 'button', class: `btn ticket${left.length === 1 ? ' is-last' : ''}`, onclick: () => onFly({ offer }) },
      el('span', { class: 'ticket-icon', 'aria-hidden': 'true' }, journey.icon),
      el('span', { class: 'ticket-words' },
        el('span', { class: 'ticket-name' }, journey.name),
        el('span', { class: 'ticket-line' }, journey.line),
        el('span', { class: 'ticket-progress' }, pips(offer), news)));
  }
  const tripOf = (state) => state.results.map((r) => ({ code: r.answer.code, name: r.answer.name, at: r.at, correct: r.correct }));

  return {
    root,
    hide() { root.hidden = true; flyBtn = null; },

    /** The road stays in view above the choices, to look at while she thinks. */
    showQuestion(/** @type {import('../contracts.js').TourState} */ state) {
      const again = state.struck.length > 0;
      const choices = state.choices.map((c) => {
        const out = state.struck.includes(c.code);
        return el('button', {
          type: 'button', class: `btn option${out ? ' is-out' : ''}`, disabled: out,
          'aria-label': out ? `${c.name}, not this one` : c.name, onclick: () => onPick(c.code),
        }, el('span', { class: 'option-flag', 'aria-hidden': 'true' }, flagOf(c.code)), el('span', { class: 'option-name' }, c.name));
      });
      show('is-question', el('div', { class: `panel question${again ? ' is-again' : ''}` },
        el('div', { class: 'question-head' },
          el('h2', { role: 'status' }, again ? 'Not quite. Have another go!' : 'Where in the world are you?'),
          el('span', { class: 'question-points' }, `${state.golden ? '🌟 ' : ''}${formatWhole(state.pointsNow)} points`)),
        state.clues.length > 0 && el('ul', { class: 'question-clues' },
          state.clues.map((c) => el('li', {}, el('span', { 'aria-hidden': 'true' }, `${c.icon} `), c.text))),
        el('div', { class: `options options-${state.choices.length}`, role: 'group', 'aria-label': 'Countries' }, choices)));
    },

    /**
     * @param {import('../contracts.js').TourState} state
     * @param {Object} [extra]
     * @param {boolean} [extra.newStamp]    her first right answer for this country
     * @param {boolean} [extra.newGold]     the stamp has just turned gold
     * @param {boolean} [extra.remembered]  she missed it last time
     * @param {import('../core/journeys.js').JourneyProgress} [extra.progress]  how the country's journey stands now
     * @param {boolean} [extra.finished]    that journey has just been finished
     * @param {Array} [extra.offers]        journeys to choose the next flight from (offerJourneys)
     */
    showReveal(state, { newStamp = false, newGold = false, remembered = false, progress = null, finished = false, offers = [] } = {}) {
      const { answer, guess, correct } = state;
      const name = answer.name;
      let line;
      if (!correct) {
        const km = haversineM(centreOf(guess.code), centreOf(answer.code)) / 1000;
        const far = formatWhole(Math.round((units === 'mi' ? km / 1.609344 : km) / 10) * 10);
        line = `You said ${guess.name}, ${far} ${unitName(units, far)} away.`;
      } else if (remembered) line = 'You missed this one before. Not today!';
      else if (state.results[state.results.length - 1].tries > 1) line = 'Got it on the second go.';
      else if (state.streak >= 3) line = `${state.streak} in a row! Points now count ×${state.multiplier}.`;
      else line = 'Well spotted!';

      flyBtn = el('button', { type: 'button', class: 'btn primary fly-btn', onclick: () => onFly() }, el('i', { class: 'fly-fill', 'aria-hidden': 'true' }),
        el('span', { class: 'fly-title' }, state.timeUp ? 'Finish' : offers.length ? 'Surprise me ✈' : 'Fly on ✈'));
      const others = state.timeUp
        ? [el('button', { type: 'button', class: 'btn', onclick: () => onFly({ encore: true }) }, el('span', { class: 'fly-title' }, 'One more country'), !state.finaleDone && el('span', { class: 'fly-sub' }, 'double points'))]
        : [el('button', { type: 'button', class: 'btn stay-btn', onclick: onStay }, 'Stay here'), ...offers.map(ticket)];
      const stamp = newStamp || newGold;
      show('is-reveal', el('div', { class: `postcard ${correct ? 'is-right' : 'is-miss'}${stamp ? ' has-stamp' : ''}` },
        el('div', { class: 'postcard-map' }, map.el),
        el('div', { class: 'postcard-words' },
          el('p', { class: 'postcard-from' }, correct ? 'Yes! Greetings from' : 'This one was'),
          el('h2', { class: 'postcard-name', role: 'status' }, name, !stamp && el('span', { 'aria-hidden': 'true' }, ` ${flagOf(answer.code)}`)),   // a stamp shows the flag
          state.place && el('p', { class: 'postcard-place' }, state.place),
          el('p', { class: 'postcard-line' }, line),
          el('p', { class: 'postcard-fact' }, factOf(answer.code)),
          finished && el('p', { class: 'postcard-journey is-finished' }, `🏆 ${progress.journey.name} finished! +${formatWhole(JOURNEY_BONUS)}`),
          !finished && newStamp && el('p', { class: 'postcard-journey' }, `${progress.journey.icon} ${progress.journey.name}`, pips(progress))),
        el('div', { class: 'postcard-corner' },
          correct ? el('div', { class: 'postcard-points' }, `${state.golden ? '🌟 ' : ''}+${formatWhole(state.lastPoints)}`) : null,
          stamp ? el('div', { class: `postcard-stamp${newGold ? ' is-gold' : ''}` }, el('span', {}, flagOf(answer.code)), newGold ? 'Gold stamp' : 'New stamp') : null)),
      el('div', { class: 'reveal-btns' }, others, flyBtn));
      map.showTrip(tripOf(state), { guess: correct ? null : guess, fly: true });
      if (stamp || finished) confetti(root, { pieces: finished ? 120 : 40 });
      flyBtn.focus({ preventScroll: true });
    },

    /** How full the button is (0..1): she flies on by herself when it is. */
    setCountdown(frac) {
      if (flyBtn) flyBtn.firstChild.style.transform = `scaleX(${frac.toFixed(3)})`;
    },

    /**
     * @param {Object} r
     * @param {import('../contracts.js').TourState} r.state
     * @param {import('../core/rideRecord.js').RideNews|null} r.news  null if the ride was too short to keep
     * @param {string} r.goal   the next thing to ride for
     */
    showResults({ state, news, goal }) {
      const seen = state.results.length;
      const right = state.results.filter((r) => r.correct).length;
      const firsts = [];
      if (news) {
        if (news.points.isNewLevel) firsts.push(`${travellerLevel(news.points.after).vehicle} You are now ${/^[AEIOU]/.test(travellerLevel(news.points.after).name) ? 'an' : 'a'} ${travellerLevel(news.points.after).name}!`);
        for (const j of news.journeys) firsts.push(`🏆 ${j.name} finished`);
        if (news.isNewHighScore) firsts.push('★ Your best score yet!');
        if (news.newStamps.length) firsts.push(`${count(news.newStamps.length, 'new stamp')} in your passport`);
        if (news.bestSplit) firsts.push(`⏱ Fastest ${units === 'mi' ? 'mile' : 'kilometre'} yet: ${formatDuration(news.bestSplit.ms)}`);
        if (news.newBadges.length > 3) firsts.push(`🏅 ${news.newBadges.length} new badges`);
        else for (const b of news.newBadges) firsts.push(`🏅 ${b.name}`);
      }
      const stat = (value, label) => el('div', { class: 'stat' }, el('span', { class: 'stat-value' }, value), el('span', { class: 'stat-label' }, label));
      const again = button('Ride again', onRideAgain, { cls: 'primary' });
      show('is-results', el('div', { class: 'panel results' },
        el('h2', {}, !news ? 'That was a quick one' : seen === 0 ? 'Nice ride!' : seen === 1 ? 'You visited a country!' : `You visited ${seen} countries!`),
        el('div', { class: 'results-main' },
          el('div', { class: 'results-map' }, map.el),
          el('div', { class: 'stats' },
            stat(formatWhole(state.score), 'points'),
            stat(formatDistance(state.pedalledM, units), distanceWord(units)),
            stat(formatDuration(state.elapsedMs), 'riding'),
            seen > 0 && stat(`${right} of ${seen}`, 'right'))),
        seen > 0 && el('ul', { class: 'result-flags' }, state.results.map((r) => el('li', { class: r.correct ? 'is-right' : '', 'aria-label': `${r.answer.name}, ${r.correct ? 'right' : 'missed'}` },
          el('span', { 'aria-hidden': 'true' }, flagOf(r.answer.code)), r.answer.name))),
        firsts.length > 0 && el('ul', { class: 'firsts', role: 'status' }, firsts.map((f) => el('li', { class: 'badge' }, f))),
        news && el('div', { class: 'results-level' }, createLevelBar(news.points.after, news.points.before)),
        el('p', { class: 'next-goal' }, news ? `Next: ${goal}` : 'Too short to count, so nothing was saved.'),
        el('div', { class: 'btn-row' }, button('Home', onHome), again)));
      map.showTrip(tripOf(state));
      if (firsts.length) confetti(root, { pieces: 90 });
      flyBtn = null;
      again.focus({ preventScroll: true });
    },
  };
}
