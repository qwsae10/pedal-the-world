// A country's shape, small and plain: the empty space in the passport where its
// stamp will go.
const SIZE = 100;
const RAD = Math.PI / 180;

/** @param {Array<Array<[number, number]>>} rings  countries.outline(code) @returns {SVGSVGElement} */
export function silhouette(rings) {
  const boxOf = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]);
  const boxes = rings.map((ring) => ({ ring, box: boxOf(ring) }));
  const area = ({ box }) => (box[2] - box[0]) * (box[3] - box[1]);
  const main = boxes.reduce((a, b) => (area(b) > area(a) ? b : a));
  const [left, bottom, right, top] = main.box;
  const squash = Math.cos(((bottom + top) / 2) * RAD);
  const scale = SIZE / Math.max((right - left) * squash, top - bottom);
  const dx = (SIZE - (right - left) * squash * scale) / 2;
  const dy = (SIZE - (top - bottom) * scale) / 2;
  // Islands near the mainland belong in the picture; far-off territories do not.
  const near = boxes.filter(({ box }) => box[0] >= left - 1 && box[2] <= right + 1 && box[1] >= bottom - 1 && box[3] <= top + 1);
  let d = '';
  for (const { ring } of near) {
    let last = null;
    for (const [lng, lat] of ring) {
      const p = [dx + (lng - left) * squash * scale, dy + (top - lat) * scale];
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 1.2) continue;   // finer than anyone can see
      d += `${last ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      last = p;
    }
    d += 'Z';
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `-2 -2 ${SIZE + 4} ${SIZE + 4}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'silhouette');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
