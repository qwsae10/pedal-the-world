// What comes up over the road on World Tour: the question, the postcard with
// the answer, and the end of the ride. One thing to do at a time.
import { el, button, clear, append } from './dom.js';
import { flagOf } from './flags.js';
import { formatDistance, formatDuration, distanceWord, formatWhole, count } from './format.js';
import { haversineM } from '../core/geo.js';
import { confetti } from './confetti.js';

const unitName = (units, n) => (units === 'mi' ? (n === '1' ? 'mile' : 'miles') : 'km');

/**
 * @param {Object} o
 * @param {string} o.units
 * @param {(code: string) => void} o.onPick
 * @param {() => void} o.onFly        on to a new country (or to the results when time is up)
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
  let flyText = null;

  function show(kind, ...children) {
    clear(root);
    root.className = `overlay tour ${kind}`;
    append(root, children);
    root.hidden = false;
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
          el('span', { class: 'question-points' }, `${formatWhole(state.pointsNow)} points`)),
        state.clues.length > 0 && el('ul', { class: 'question-clues' },
          state.clues.map((c) => el('li', {}, el('span', { 'aria-hidden': 'true' }, `${c.icon} `), c.text))),
        el('div', { class: `options options-${state.choices.length}`, role: 'group', 'aria-label': 'Countries' }, choices)));
    },

    /**
     * @param {import('../contracts.js').TourState} state
     * @param {{newStamp?: boolean, remembered?: boolean}} [extra]
     *   newStamp: her first right answer for this country. remembered: she missed it last time.
     */
    showReveal(state, { newStamp = false, remembered = false } = {}) {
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

      flyText = el('span', {}, state.timeUp ? 'Finish' : 'Fly on ✈');
      flyBtn = el('button', { type: 'button', class: 'btn primary fly-btn', onclick: onFly }, el('i', { class: 'fly-fill', 'aria-hidden': 'true' }), flyText);
      show('is-reveal', el('div', { class: `postcard ${correct ? 'is-right' : 'is-miss'}${newStamp ? ' has-stamp' : ''}` },
        el('div', { class: 'postcard-map' }, map.el),
        el('div', { class: 'postcard-words' },
          el('p', { class: 'postcard-from' }, correct ? 'Yes! Greetings from' : 'This one was'),
          el('h2', { class: 'postcard-name', role: 'status' }, name, !newStamp && el('span', { 'aria-hidden': 'true' }, ` ${flagOf(answer.code)}`)),   // a new stamp shows the flag
          state.place && el('p', { class: 'postcard-place' }, state.place),
          el('p', { class: 'postcard-line' }, line),
          el('p', { class: 'postcard-fact' }, factOf(answer.code))),
        el('div', { class: 'postcard-corner' },
          correct ? el('div', { class: 'postcard-points' }, `+${formatWhole(state.lastPoints)}`) : null,
          newStamp ? el('div', { class: 'postcard-stamp' }, el('span', {}, flagOf(answer.code)), 'New stamp') : null)),
      el('div', { class: 'reveal-btns' }, !state.timeUp && button('Stay here', onStay), flyBtn));
      map.showTrip(tripOf(state), { guess: correct ? null : guess, fly: true });
      if (newStamp) confetti(root, { pieces: 40 });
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
        if (news.isNewHighScore) firsts.push('★ Your best score yet!');
        if (news.newStamps.length) firsts.push(`${count(news.newStamps.length, 'new stamp')} in your passport`);
        if (news.bestSplit) firsts.push(`⏱ Fastest ${units === 'mi' ? 'mile' : 'kilometre'} yet: ${formatDuration(news.bestSplit.ms)}`);
        for (const b of news.newBadges) firsts.push(`🏅 ${b.name}`);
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
        el('p', { class: 'next-goal' }, news ? `Next: ${goal}` : 'Too short to count, so nothing was saved.'),
        el('div', { class: 'btn-row' }, button('Home', onHome), again)));
      map.showTrip(tripOf(state));
      if (firsts.length) confetti(root, { pieces: 90 });
      flyBtn = null;
      again.focus({ preventScroll: true });
    },
  };
}
