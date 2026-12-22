// The world map: her passport on the home screen, and on a ride the trip so
// far. Drawn on a canvas from the country outlines the app already has.
const LAT_TOP = 78;        // crop the empty Arctic
const LAT_BOTTOM = -56;    // and Antarctica
const WIDTH = 1200;        // drawing size in canvas pixels
const HEIGHT = Math.round((WIDTH * (LAT_TOP - LAT_BOTTOM)) / 360);
const MIN_STEP_PX = 0.6;    // skip outline points closer together than this
const FLIGHT_MS = 1100;
const MOST_ZOOM = 3.2;     // a hop between neighbours still shows the continent around it
const ZOOM_MARGIN_PX = 70;

const COLORS = { land: '#3d6480', stamped: '#ffb23e', answer: '#3ddc97', guess: '#ff8f86', route: '#ffffff' };

const px = (lng) => ((lng + 180) / 360) * WIDTH;
const py = (lat) => ((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * HEIGHT;

/** The part of the map to show, on a canvas this high, so that all of these points are in it: {k: magnification, x, y: top left}. */
function viewOf(points, high) {
  const xs = points.map((p) => px(p.lng));
  const ys = points.map((p) => py(p.lat));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.max(1, Math.min(MOST_ZOOM, WIDTH / (right - left + 2 * ZOOM_MARGIN_PX), high / (bottom - top + 2 * ZOOM_MARGIN_PX)));
  // As near the middle as the map's edges allow; a map smaller than the canvas sits in the middle.
  const place = (from, to, shown, whole) => (shown >= whole ? (whole - shown) / 2 : Math.min(whole - shown, Math.max(0, (from + to) / 2 - shown / 2)));
  return { k, x: place(left, right, WIDTH / k, WIDTH), y: place(top, bottom, high / k, HEIGHT) };
}

/** One country's shape, traced once for the whole visit. */
const shapes = new Map();
function shapeOf(countries, code) {
  if (shapes.has(code)) return shapes.get(code);
  const shape = new Path2D();
  for (const ring of countries.outline(code)) {
    let lastX = NaN, lastY = NaN;
    for (let i = 0; i < ring.length; i++) {
      const x = px(ring[i][0]), y = py(ring[i][1]);
      if (i === 0) shape.moveTo(x, y);
      else if (Math.abs(x - lastX) < MIN_STEP_PX && Math.abs(y - lastY) < MIN_STEP_PX) continue;
      else shape.lineTo(x, y);
      lastX = x; lastY = y;
    }
    shape.closePath();
  }
  shapes.set(code, shape);
  return shape;
}
function fill(g, countries, codes, color) {
  g.fillStyle = color;
  for (const code of codes) g.fill(shapeOf(countries, code));
}
/** Dots, lines and the plane stay the same size on screen, whatever the magnification k. */
function dot(g, { lat, lng }, radius, color, edge, k = 1) {
  g.beginPath();
  g.arc(px(lng), py(lat), radius / k, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
  if (edge) { g.lineWidth = 4 / k; g.strokeStyle = edge; g.stroke(); }
}
/** Point t (0..1) along a flight that curves up a little, and the way it is heading. */
function flight(a, b, t) {
  const [x0, y0, x1, y1] = [px(a.lng), py(a.lat), px(b.lng), py(b.lat)];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - Math.hypot(x1 - x0, y1 - y0) * 0.18;
  const at = (p, c, q) => (1 - t) * (1 - t) * p + 2 * t * (1 - t) * c + t * t * q;
  const slope = (p, c, q) => 2 * (1 - t) * (c - p) + 2 * t * (q - c);
  return { x: at(x0, cx, x1), y: at(y0, cy, y1), angle: Math.atan2(slope(y0, cy, y1), slope(x0, cx, x1)) };
}
function flightLine(g, a, b, k, upTo = 1) {
  g.beginPath();
  for (let i = 0; i <= 30 * upTo; i++) { const p = flight(a, b, i / 30); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }
  g.setLineDash([9 / k, 9 / k]);
  g.lineWidth = 4 / k;
  g.strokeStyle = COLORS.route;
  g.stroke();
  g.setLineDash([]);
}
function plane(g, p, k) {
  g.save();
  g.translate(p.x, p.y);
  g.rotate(p.angle);
  g.scale(1 / k, 1 / k);
  g.beginPath();   // nose to the right
  for (const [x, y] of [[20, 0], [10, -4], [2, -4], [-7, -18], [-12, -18], [-6, -4], [-13, -4], [-18, -10], [-22, -10], [-19, 0],
    [-22, 10], [-18, 10], [-13, 4], [-6, 4], [-12, 18], [-7, 18], [2, 4], [10, 4]]) g.lineTo(x, y);
  g.closePath();
  g.fillStyle = '#fff';
  g.shadowColor = 'rgba(0,0,0,.5)';
  g.shadowBlur = 8;
  g.fill();
  g.restore();
}

const WHOLE = { k: 1, x: 0, y: 0 };

/** @param {ReturnType<import('../core/countries.js').createCountryIndex>} countries */
export function createWorldMap(countries) {
  const canvas = document.createElement('canvas');
  canvas.className = 'world-map';
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.setAttribute('role', 'img');
  const g = canvas.getContext('2d');
  let raf = 0;

  const blank = () => Object.assign(document.createElement('canvas'), { width: WIDTH, height: canvas.height });
  const plain = () => { g.setTransform(1, 0, 0, 1, 0, 0); };
  const look = ({ k, x, y }) => { g.setTransform(k, 0, 0, k, -x * k, -y * k); };
  /** Clears the map and draws the land, magnified for `view`. */
  function base(view) {
    cancelAnimationFrame(raf);
    plain();
    g.clearRect(0, 0, WIDTH, canvas.height);
    look(view);
    fill(g, countries, countries.allCodes, COLORS.land);
  }

  return {
    el: canvas,

    /** Every country she has a stamp for, lit up. */
    showStamps(codes) {
      base(WHOLE);
      fill(g, countries, codes, COLORS.stamped);
      for (const code of codes) dot(g, countries.centreOf(code), 5, COLORS.stamped);   // the tiny ones need help
      canvas.setAttribute('aria-label', `World map with ${codes.length} stamped countries lit up`);
    },

    /**
     * The trip so far, each stop {code, name, at, correct}. The last flight is
     * drawn as she watches if `fly` is set. guess: a wrong answer to show as well.
     * The map takes the shape of the box it is in, so put it on screen first.
     */
    showTrip(stops, { guess = null, fly = false } = {}) {
      const { clientWidth: w, clientHeight: h } = canvas;
      canvas.height = w > 0 ? Math.max(HEIGHT, Math.round((WIDTH * h) / w)) : HEIGHT;
      const last = stops[stops.length - 1];
      const from = stops[stops.length - 2];
      const close = guess || fly;      // an answer: only this hop matters
      const points = (close ? [from, last].filter(Boolean) : stops).map((s) => s.at);
      if (guess) points.push(countries.centreOf(guess.code));
      const view = points.length ? viewOf(points, canvas.height) : WHOLE;
      const { k } = view;
      base(view);
      if (guess) fill(g, countries, [guess.code], COLORS.guess);
      fill(g, countries, stops.slice(0, close ? -1 : undefined).map((s) => s.code), COLORS.stamped);
      if (last && close) fill(g, countries, [last.code], COLORS.answer);
      for (let i = 1; i < stops.length - (fly ? 1 : 0); i++) flightLine(g, stops[i - 1].at, stops[i].at, k);
      for (const s of stops.slice(0, -1)) dot(g, s.at, 6, '#fff', null, k);
      canvas.setAttribute('aria-label', last ? `World map of the trip, ${stops.map((s) => s.name).join(', then ')}` : 'World map');
      if (!last) return;
      if (!fly || !from) { dot(g, last.at, 9, COLORS.answer, '#fff', k); return; }
      const still = blank();
      still.getContext('2d').drawImage(canvas, 0, 0);
      const began = performance.now();
      const step = (now) => {
        const t = Math.min(1, Math.max(0, (now - began) / FLIGHT_MS));
        const eased = t * t * (3 - 2 * t);
        plain();
        g.clearRect(0, 0, WIDTH, canvas.height);
        g.drawImage(still, 0, 0);
        look(view);
        flightLine(g, from.at, last.at, k, eased);
        dot(g, from.at, 6, '#fff', null, k);
        if (t < 1) { plane(g, flight(from.at, last.at, eased), k); raf = requestAnimationFrame(step); } else dot(g, last.at, 9, COLORS.answer, '#fff', k);
      };
      raf = requestAnimationFrame(step);
    },
  };
}
