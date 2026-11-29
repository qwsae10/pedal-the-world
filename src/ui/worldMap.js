// A small world map for the answer: every country faintly, the right one lit
// up, and her wrong guess (if any) in red, so each answer teaches where it was.
// Drawn on a canvas from the country outlines the app already has.
const LAT_TOP = 84;        // crop the empty Arctic
const LAT_BOTTOM = -58;    // and Antarctica
const WIDTH = 560;         // drawing size in canvas pixels
const HEIGHT = Math.round((WIDTH * (LAT_TOP - LAT_BOTTOM)) / 360);
const MIN_STEP_PX = 0.7;   // skip outline points closer together than this

const COLORS = { sea: '#16222e', land: '#40566a', answer: '#46c98a', guess: '#ff8a80', ring: '#ffffff' };

const px = (lng) => ((lng + 180) / 360) * WIDTH;
const py = (lat) => ((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * HEIGHT;

/**
 * @param {ReturnType<import('../core/countries.js').createCountryIndex>} countries
 */
export function createWorldMap(countries) {
  const canvas = document.createElement('canvas');
  canvas.className = 'world-map';
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.setAttribute('role', 'img');
  const g = canvas.getContext('2d');
  let world = null;   // the plain map, drawn once

  function trace(c, rings) {
    for (const ring of rings) {
      let lastX = NaN, lastY = NaN;
      for (let i = 0; i < ring.length; i++) {
        const x = px(ring[i][0]), y = py(ring[i][1]);
        if (i === 0) c.moveTo(x, y);
        else if (Math.abs(x - lastX) < MIN_STEP_PX && Math.abs(y - lastY) < MIN_STEP_PX) continue;
        else c.lineTo(x, y);
        lastX = x; lastY = y;
      }
      c.closePath();
    }
  }
  function fill(c, code, color) {
    const rings = countries.outline(code);
    if (!rings.length) return;
    c.beginPath();
    trace(c, rings);
    c.fillStyle = color;
    c.fill();
  }
  /** A ring round the country so the eye finds it, however small it is. */
  function ring(c, code, color, radius) {
    const p = countries.centreOf(code);
    if (!p) return;
    c.beginPath();
    c.arc(px(p.lng), py(p.lat), radius, 0, Math.PI * 2);
    c.lineWidth = 3;
    c.strokeStyle = color;
    c.stroke();
  }

  function drawWorld() {
    world = document.createElement('canvas');
    world.width = WIDTH;
    world.height = HEIGHT;
    const c = world.getContext('2d');
    c.fillStyle = COLORS.sea;
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.beginPath();
    for (const code of countries.allCodes) trace(c, countries.outline(code));
    c.fillStyle = COLORS.land;
    c.fill();
  }

  return {
    el: canvas,
    /** Shows where the answer is, and where her guess was if it was wrong. */
    show(answer, guess) {
      if (!world) drawWorld();
      g.drawImage(world, 0, 0);
      const wrong = guess && guess.code !== answer.code ? guess : null;
      if (wrong) { fill(g, wrong.code, COLORS.guess); ring(g, wrong.code, COLORS.guess, 9); }
      fill(g, answer.code, COLORS.answer);
      ring(g, answer.code, COLORS.ring, 13);
      canvas.setAttribute('aria-label', wrong
        ? `World map: ${answer.name} in green, ${wrong.name} in red`
        : `World map with ${answer.name} in green`);
    },
  };
}
