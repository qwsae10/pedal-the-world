// A short burst of confetti for the big moments: a new high score, a new
// passport stamp, a sprint won. Pieces are plain elements moved by CSS.
const COLORS = ['#ffb23e', '#46c98a', '#7cc4ff', '#ff8a80', '#ffffff', '#f6d365'];
const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/**
 * @param {HTMLElement} host   positioned element to rain over
 * @param {{pieces?: number}} [opts]
 */
export function confetti(host, { pieces = 60 } = {}) {
  if (still() || !host) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < pieces; i++) {
    const p = document.createElement('i');
    const s = p.style;
    s.left = `${Math.random() * 100}%`;
    s.background = COLORS[i % COLORS.length];
    s.setProperty('--drift', `${(Math.random() * 2 - 1) * 180}px`);
    s.setProperty('--spin', `${(Math.random() * 2 - 1) * 900}deg`);
    s.animationDuration = `${1.6 + Math.random() * 1.2}s`;
    s.animationDelay = `${Math.random() * 0.35}s`;
    s.width = `${8 + Math.random() * 8}px`;
    s.height = `${10 + Math.random() * 10}px`;
    layer.appendChild(p);
  }
  host.appendChild(layer);
  setTimeout(() => layer.remove(), 3400);
}
