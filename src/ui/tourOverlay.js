// Full-screen layer for World Tour's question, its answer and the ride summary.
import { el, button, clear, append } from './dom.js';
import { formatDistance, formatDuration, distanceUnitLabel } from './format.js';
import { confetti } from './confetti.js';

/** "FR" -> the French flag emoji. */
export function flagOf(code) {
  if (!/^[A-Z]{2}$/.test(code || '')) return '';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
const RATINGS = [['fun', '😀 Fun'], ['ok', '😐 OK'], ['dull', '🥱 Dull']];
export const points = (n) => Math.round(n).toLocaleString('en-US');

/**
 * @param {Object} o
 * @param {string} o.units
 * @param {(code: string) => void} o.onPick
 * @param {() => void} o.onFly        fly on to a new country (or to the results when time is up)
 * @param {() => void} o.onStay       keep riding this road
 * @param {() => void} o.onHome
 * @param {() => void} o.onRideAgain
 * @param {(fun: string) => void} [o.onRate]  her one-tap verdict on the ride
 * @param {{el: HTMLElement, show: (answer: object, guess: object) => void}} [o.map]  world map for the answer
 */
export function createTourOverlay({ units, onPick, onFly, onStay, onHome, onRideAgain, onRate = () => {}, map = null }) {
  const panel = el('div', { class: 'panel guess-panel' });
  const root = el('div', { class: 'overlay overlay-dim', hidden: true }, panel);
  let flyBtn = null;
  let flyLabel = '';

  /** @param {import('../contracts.js').TourState} state */
  function choiceGrid(state, revealed) {
    const grid = el('div', { class: `options options-${state.choices.length}`, role: 'group', 'aria-label': 'Answers' });
    for (const c of state.choices) {
      let mark = '';
      let cls = 'option';
      let suffix = '';
      if (revealed) {
        if (c.code === state.answer.code) { cls += ' is-correct'; mark = '✓ '; suffix = ' (correct)'; }
        else if (state.guess && c.code === state.guess.code) { cls += ' is-wrong'; mark = '✗ '; suffix = ' (your answer, not correct)'; }
        else cls += ' is-other';
      }
      grid.append(el('button', {
        type: 'button', class: `btn ${cls}`, disabled: revealed,
        'aria-label': revealed ? `${c.name}${suffix}` : c.name,
        onclick: revealed ? null : () => onPick(c.code),
      }, el('span', { class: 'option-flag', 'aria-hidden': 'true' }, flagOf(c.code)), mark + c.name));
    }
    return grid;
  }

  /** One tap to say how the ride was. Changing her mind is fine: the last tap counts. */
  function rateRow() {
    const row = el('div', { class: 'rate-row', role: 'group', 'aria-label': 'How was that ride?' }, el('span', { class: 'rate-ask' }, 'How was that ride?'));
    const buttons = RATINGS.map(([id, label]) => el('button', {
      type: 'button', class: 'btn rate-btn', 'aria-pressed': 'false',
      onclick: (e) => {
        for (const b of buttons) { const on = b === e.currentTarget; b.classList.toggle('is-chosen', on); b.setAttribute('aria-pressed', String(on)); }
        onRate(id);
      },
    }, label));
    row.append(...buttons);
    return row;
  }

  return {
    root,
    hide() { root.hidden = true; flyBtn = null; },

    /** @param {import('../contracts.js').TourState} state */
    showQuestion(state) {
      clear(panel);
      panel.classList.remove('is-right', 'is-miss');
      append(panel, [
        el('h2', { class: 'guess-title' }, 'Which country is this?'),
        el('p', { class: 'guess-sub' }, `${state.choices.length} choices · ${points(state.pointsNow)} points`),
        choiceGrid(state, false),
      ]);
      root.hidden = false;
    },

    /**
     * @param {import('../contracts.js').TourState} state
     * @param {{newStamp?: boolean}} [extra]  newStamp: her first right answer for this country
     */
    showReveal(state, { newStamp = false } = {}) {
      flyLabel = state.timeUp ? 'See results' : 'Fly on ✈';
      flyBtn = button(flyLabel, onFly, { cls: 'primary' });
      let streak = '';
      if (state.streak >= 2) {
        streak = `🔥 ${state.streak} in a row`;
        if (state.multiplier > 1) streak += ` · next answer ×${state.multiplier}`;
      }
      if (map) map.show(state.answer, state.guess);
      if (newStamp) confetti(root, { pieces: 40 });
      clear(panel);
      panel.classList.remove('is-right', 'is-miss');
      void panel.offsetWidth;   // restart the animation
      panel.classList.add(state.correct ? 'is-right' : 'is-miss');
      append(panel, [
        el('div', { class: 'reveal-head' },
          el('div', { class: 'reveal-words' },
            el('h2', { class: `guess-title ${state.correct ? 'is-correct' : 'is-wrong'}`, role: 'status' },
              state.correct ? `✓ Correct! +${points(state.lastPoints)}` : '✗ Not this time'),
            el('p', { class: 'reveal-line' }, `${flagOf(state.answer.code)} It was ${state.answer.name}`),
            newStamp && el('p', { class: 'reveal-stamp' }, '📮 New passport stamp!'),
            streak && el('p', { class: 'reveal-streak' }, streak)),
          map && map.el),
        choiceGrid(state, true),
        el('div', { class: 'reveal-foot' },
          el('span', { class: 'score-line' }, `Score ${points(state.score)}`),
          el('div', { class: 'reveal-btns' }, !state.timeUp && button('Stay here', onStay), flyBtn)),
        state.timeUp && el('p', { class: 'muted-line' }, "Time's up. That was the last one."),
      ]);
      root.hidden = false;
      flyBtn.focus({ preventScroll: true });
    },

    /** Seconds until she flies on by herself, shown on the button. */
    setCountdown(seconds) {
      if (flyBtn) flyBtn.textContent = seconds > 0 ? `${flyLabel} · ${seconds}` : flyLabel;
    },

    /**
     * @param {{state: import('../contracts.js').TourState, news: import('../core/rideRecord.js').RideNews|null}} r
     *   news: what the ride added to her records; null if it was too short to keep
     */
    showResults({ state, news, splits = [] }) {
      const right = state.results.filter((r) => r.correct).length;
      const rows = state.results.map((r) => el('li', { class: `result-row ${r.correct ? 'is-correct' : 'is-wrong'}` },
        el('span', { class: 'result-mark', 'aria-hidden': 'true' }, r.correct ? '✓' : '✗'),
        el('span', { class: 'result-name' }, `${flagOf(r.answer.code)} ${r.answer.name}`),
        el('span', { class: 'result-note' }, r.correct ? `+${points(r.points)}` : `you said ${r.guess.name}`),
      ));
      // Everything this ride did for the first time, each on its own line.
      const firsts = [];
      if (news) {
        if (news.isNewHighScore) firsts.push('★ New high score!');
        if (news.bestSplit) firsts.push(`⏱ Fastest ${units === 'mi' ? 'mile' : 'kilometre'} yet: ${formatDuration(news.bestSplit.ms)}`);
        if (news.newStamps.length) {
          firsts.push(`New in your passport: ${news.newStamps.map((c) => `${flagOf(c.code)} ${c.name}`).join(', ')}`);
        }
        for (const b of news.newBadges) firsts.push(`🏅 ${b.name}`);
      }
      const again = button('Ride again', onRideAgain, { cls: 'primary' });
      if (news && (news.isNewHighScore || news.newBadges.length || news.bestSplit)) confetti(root, { pieces: 90 });
      clear(panel);
      panel.classList.remove('is-right', 'is-miss');
      append(panel, [
        el('h2', { class: 'guess-title' }, 'Ride complete'),
        el('p', { class: 'big-score' }, el('span', { class: 'num' }, points(state.score)), ' points'),
        firsts.length > 0 && el('ul', { class: 'firsts', role: 'status' }, firsts.map((f) => el('li', { class: 'badge' }, f))),
        el('p', { class: 'muted-line' },
          `${formatDistance(state.pedalledM, units)} ${distanceUnitLabel(units)} in ${formatDuration(state.elapsedMs)}`
          + ` · ${points(state.distancePoints)} points from pedalling`),
        state.results.length > 0 && el('p', { class: 'muted-line' },
          `${right} of ${state.results.length} countries right · best streak ${state.bestStreak}`),
        splits.length > 0 && el('p', { class: 'muted-line' },
          `${units === 'mi' ? 'Miles' : 'Kilometres'}: ${splits.map((s) => formatDuration(s.ms)).join(' · ')}`),
        state.bonusPoints > 0 && el('p', { class: 'muted-line' }, `${points(state.bonusPoints)} bonus points from sprints`),
        !news && el('p', { class: 'muted-line' }, 'Too short to count as a ride this time.'),
        state.pedalledM > 0 && rateRow(),
        rows.length > 0 && el('ul', { class: 'result-list' }, rows),
        el('div', { class: 'btn-row' }, again, button('Home', onHome)),
      ]);
      root.hidden = false;
      flyBtn = null;
      again.focus({ preventScroll: true });
    },
  };
}
