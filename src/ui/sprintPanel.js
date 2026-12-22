// Sprint zones: now and then, a short burst for bonus points. The rules are in
// src/core/sprint.js; this shows them.
import { el } from './dom.js';
import { createSprintPlanner, SPRINT_DEFAULTS } from '../core/sprint.js';
import { formatSpeed, formatWhole, speedUnitLabel } from './format.js';

/**
 * @param {Object} o
 * @param {boolean} o.enabled
 * @param {number} o.targetMps
 * @param {string} o.units
 * @param {{play: (name: string) => void}} o.sound
 * @param {(points: number) => void} o.onWon
 */
export function createSprintPanel({ enabled, targetMps, units, sound, onWon }) {
  // For trying sprints out without waiting minutes for one: add ?sprintGapS=5 to the address.
  const devGapS = parseFloat(new URLSearchParams(location.search).get('sprintGapS'));
  const timing = devGapS > 0 ? { gapMinMs: devGapS * 1000, gapMaxMs: devGapS * 1000 } : {};
  const planner = createSprintPlanner({ rng: Math.random, enabled, config: { ...timing, targetMps } });
  const speedText = (mps) => `${formatSpeed(mps, units)} ${speedUnitLabel(units)}`;

  const title = el('span', { class: 'sprint-title' });
  const sub = el('span', { class: 'sprint-sub' });
  const fill = el('div', { class: 'sprint-fill' });
  const root = el('div', { class: 'panel sprint', hidden: true, role: 'status' }, title, sub, el('div', { class: 'sprint-bar' }, fill));
  let phase = 'idle';

  const off = planner.onState((s) => {
    const changed = s.phase !== phase;
    phase = s.phase;
    root.hidden = phase === 'idle';
    root.classList.toggle('is-won', phase === 'result' && s.success === true);
    root.classList.toggle('is-ahead', phase === 'sprinting' && s.averageMps >= s.targetMps);
    if (phase === 'ready') {
      if (changed) sound.play('sprint');
      title.textContent = `Sprint in ${Math.ceil(s.remainingMs / 1000)}…`;
      sub.textContent = `Hold ${speedText(s.targetMps)} for +${formatWhole(SPRINT_DEFAULTS.bonusPoints)}`;
      fill.style.transform = 'scaleX(0)';
    } else if (phase === 'sprinting') {
      title.textContent = `Sprint! ${Math.ceil(s.remainingMs / 1000)}`;
      sub.textContent = `Averaging ${speedText(s.averageMps)} · need ${speedText(s.targetMps)}`;
      fill.style.transform = `scaleX(${s.progress.toFixed(3)})`;
    } else if (phase === 'result' && changed) {
      fill.style.transform = 'scaleX(1)';
      title.textContent = s.success ? `Sprint won! +${formatWhole(s.bonusPoints)}` : 'Good effort!';
      sub.textContent = `You averaged ${speedText(s.averageMps)}`;
      if (s.success) { sound.play('sprintWon'); onWon(s.bonusPoints); }
    }
  });
  return { root, update: planner.update, get isBusy() { return phase !== 'idle'; }, destroy: off };
}
