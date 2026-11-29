// Pure maths for the depth glide test: camera poses from Mapillary, per-pixel
// depth (a simple road-and-walls guess, or AI depth fitted to the road), and
// turning a photo plus depth into a 3D mesh in a shared local frame.
//
// Frames: world is local East-North-Up in metres. Cameras follow OpenSfM:
// x right, y down, z forward. R maps world -> camera, so world = R^T * cam + C.

const EARTH_R = 6378137;

/** Local ENU metres of a point relative to ref (fine for a few km). */
export function enu(lat, lng, alt, ref) {
  const x = ((lng - ref.lng) * Math.PI / 180) * EARTH_R * Math.cos(ref.lat * Math.PI / 180);
  const y = ((lat - ref.lat) * Math.PI / 180) * EARTH_R;
  return [x, y, alt - ref.alt];
}

/** Angle-axis vector -> 3x3 rotation (row-major array of 9). */
export function rodrigues(r) {
  const th = Math.hypot(r[0], r[1], r[2]);
  if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const kx = r[0] / th, ky = r[1] / th, kz = r[2] / th;
  const c = Math.cos(th), s = Math.sin(th), v = 1 - c;
  return [
    c + kx * kx * v, kx * ky * v - kz * s, kx * kz * v + ky * s,
    ky * kx * v + kz * s, c + ky * ky * v, ky * kz * v - kx * s,
    kz * kx * v - ky * s, kz * ky * v + kx * s, c + kz * kz * v,
  ];
}

/** Level camera looking along a compass heading (fallback when no SfM rotation). */
export function rotationFromHeading(headingDeg) {
  const h = headingDeg * Math.PI / 180;
  const fx = Math.sin(h), fy = Math.cos(h);
  return [fy, -fx, 0, 0, 0, -1, fx, fy, 0];
}

/** R^T * v */
export function camToWorldDir(R, v) {
  return [
    R[0] * v[0] + R[3] * v[1] + R[6] * v[2],
    R[1] * v[0] + R[4] * v[1] + R[7] * v[2],
    R[2] * v[0] + R[5] * v[1] + R[8] * v[2],
  ];
}

/**
 * Rays (camera frame, z = 1) for a grid of gw x gh vertices spanning the image.
 * focal is OpenSfM's normalised focal (divided by max(width, height)).
 * Returns {rays: Float32Array(3n), u: Float32Array(n), v: Float32Array(n)} with u,v in 0..1.
 */
export function gridRays(gw, gh, width, height, focal) {
  const n = gw * gh;
  const rays = new Float32Array(3 * n), u = new Float32Array(n), v = new Float32Array(n);
  const m = Math.max(width, height);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      const uu = i / (gw - 1), vv = j / (gh - 1);
      u[k] = uu; v[k] = vv;
      rays[3 * k] = ((uu - 0.5) * width) / m / focal;
      rays[3 * k + 1] = ((vv - 0.5) * height) / m / focal;
      rays[3 * k + 2] = 1;
    }
  }
  return { rays, u, v };
}

/** Camera-z depth where a ray meets the road plane camHeight below the camera, or Infinity. */
export function groundDepth(R, ray, camHeight) {
  const d = camToWorldDir(R, ray);
  if (d[2] > -0.01) return Infinity;
  return camHeight / -d[2];
}

/**
 * Option 3, the simple scene: road plane below, two vertical walls either side
 * of the camera's direction, and a far dome. Returns camera-z depths per vertex.
 */
export function proxyDepths(R, grid, opts) {
  const { camHeight = 1.6, wallM = 7, farM = 120 } = opts || {};
  const fwd = camToWorldDir(R, [0, 0, 1]);
  let fx = fwd[0], fy = fwd[1];
  const fl = Math.hypot(fx, fy) || 1;
  fx /= fl; fy /= fl;
  const rx = fy, ry = -fx; // horizontal right
  const n = grid.u.length;
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const ray = [grid.rays[3 * k], grid.rays[3 * k + 1], 1];
    const d = camToWorldDir(R, ray);
    let t = farM / Math.hypot(d[0], d[1], d[2]);
    if (d[2] < -0.01) t = Math.min(t, camHeight / -d[2]);
    const lat = d[0] * rx + d[1] * ry;
    if (Math.abs(lat) > 1e-3) t = Math.min(t, wallM / Math.abs(lat));
    out[k] = Math.max(0.5, t);
  }
  return out;
}

/** Bilinear sample of a row-major (w x h) array at u,v in 0..1. */
export function sample(arr, w, h, u, v) {
  const x = Math.min(w - 1, Math.max(0, u * (w - 1)));
  const y = Math.min(h - 1, Math.max(0, v * (h - 1)));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const ax = x - x0, ay = y - y0;
  const a = arr[y0 * w + x0], b = arr[y0 * w + x1], c = arr[y1 * w + x0], d = arr[y1 * w + x1];
  return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
}

/**
 * Option 4: turn AI relative disparity into metric camera-z depth.
 * Depth Anything gives disparity up to scale and shift: 1/z = a*disp + b.
 * Fit a and b on the road just in front of the camera, where the true depth
 * follows from the camera height and its rotation.
 * @param {Float32Array|number[]} disp  row-major dw x dh disparity map
 * @returns {{depths: Float32Array, a: number, b: number, samples: number}}
 */
export function fitAiDepths(R, grid, disp, dw, dh, opts) {
  const { camHeight = 1.6, farM = 150, nearM = 0.8 } = opts || {};
  const n = grid.u.length;
  const dv = new Float32Array(n);
  for (let k = 0; k < n; k++) dv[k] = sample(disp, dw, dh, grid.u[k], grid.v[k]);

  // Road samples: bottom part of the frame, central half, ground within 3..25 m.
  const xs = [], ys = [];
  for (let k = 0; k < n; k++) {
    if (grid.v[k] < 0.62 || grid.u[k] < 0.25 || grid.u[k] > 0.75) continue;
    const zg = groundDepth(R, [grid.rays[3 * k], grid.rays[3 * k + 1], 1], camHeight);
    if (!(zg > 3 && zg < 25)) continue;
    xs.push(dv[k]); ys.push(1 / zg);
  }
  // Anchor the far end: the most distant 1% of the photo (usually sky) sits at
  // farM. Fitting both scale and shift on the road alone pulls the sky in to
  // ~20 m, which makes it swim as the camera moves.
  const sorted = Float32Array.from(dv).sort();
  const dFar = sorted[Math.floor(sorted.length * 0.01)];
  const yFar = 1 / farM;
  let a = NaN, b = NaN;
  const fit = (idx) => {
    let num = 0, den = 0;
    for (const i of idx) { const dx = xs[i] - dFar; num += dx * (ys[i] - yFar); den += dx * dx; }
    if (idx.length < 8 || den < 1e-12) return null;
    const aa = num / den;
    return { a: aa, b: yFar - aa * dFar };
  };
  let idx = xs.map((_, i) => i);
  let f = fit(idx);
  if (f) {
    // Drop the worst quarter (cars, kerbs, pedestrians) and refit.
    const res = idx.map((i) => Math.abs(ys[i] - (f.a * xs[i] + f.b)));
    const cut = [...res].sort((p, q) => p - q)[Math.floor(res.length * 0.75)];
    const kept = idx.filter((_, j) => res[j] <= cut);
    f = fit(kept) || f;
  }
  if (f && f.a > 0) { a = f.a; b = f.b; }
  if (!(a > 0)) {
    // Fallback: scale only, far plane fixed.
    b = 1 / farM;
    const ratios = xs.map((x, i) => (x > 1e-6 ? (ys[i] - b) / x : NaN)).filter((r) => r > 0).sort((p, q) => p - q);
    a = ratios.length ? ratios[ratios.length >> 1] : 1;
  }
  const depths = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const inv = a * dv[k] + b;
    depths[k] = Math.min(farM, Math.max(nearM, inv > 1e-6 ? 1 / inv : farM));
  }
  return { depths, a, b, samples: xs.length };
}

/**
 * World-space mesh for one photo. Triangles across big depth jumps are dropped
 * when breakRatio is finite (holes are then filled by the neighbouring photo).
 * @returns {{positions: Float32Array, uvs: Float32Array, indices: Uint32Array}}
 */
export function buildMesh(R, C, grid, depths, gw, gh, breakRatio = Infinity) {
  const n = gw * gh;
  const positions = new Float32Array(3 * n), uvs = new Float32Array(2 * n);
  for (let k = 0; k < n; k++) {
    const z = depths[k];
    const w = camToWorldDir(R, [grid.rays[3 * k] * z, grid.rays[3 * k + 1] * z, z]);
    positions[3 * k] = w[0] + C[0];
    positions[3 * k + 1] = w[1] + C[1];
    positions[3 * k + 2] = w[2] + C[2];
    uvs[2 * k] = grid.u[k];
    uvs[2 * k + 1] = 1 - grid.v[k];
  }
  // Confidence per vertex: low where depth jumps between neighbours (the
  // stretched "rubber sheet" at object edges), so the blend prefers the other
  // photo's clean pixels there without ever leaving a hole.
  const conf = new Float32Array(n);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      let lo = depths[k], hi = depths[k];
      if (i > 0) { lo = Math.min(lo, depths[k - 1]); hi = Math.max(hi, depths[k - 1]); }
      if (i < gw - 1) { lo = Math.min(lo, depths[k + 1]); hi = Math.max(hi, depths[k + 1]); }
      if (j > 0) { lo = Math.min(lo, depths[k - gw]); hi = Math.max(hi, depths[k - gw]); }
      if (j < gh - 1) { lo = Math.min(lo, depths[k + gw]); hi = Math.max(hi, depths[k + gw]); }
      const r = hi / lo;
      conf[k] = Math.min(1, Math.max(0.03, 1 - (r - 1.06) / 0.35));
    }
  }
  const idx = [];
  const ok = (a, b, c) => {
    if (!isFinite(breakRatio)) return true;
    const lo = Math.min(depths[a], depths[b], depths[c]), hi = Math.max(depths[a], depths[b], depths[c]);
    return hi / lo <= breakRatio;
  };
  for (let j = 0; j < gh - 1; j++) {
    for (let i = 0; i < gw - 1; i++) {
      const a = j * gw + i, b = a + 1, c = a + gw, d = c + 1;
      if (ok(a, c, b)) idx.push(a, c, b);
      if (ok(b, c, d)) idx.push(b, c, d);
    }
  }
  return { positions, uvs, conf, indices: new Uint32Array(idx) };
}

/** Moving average, used to smooth noisy SfM altitudes. */
export function smooth(values, radius) {
  return values.map((_, i) => {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(values.length - 1, i + radius); k++) { s += values[k]; c++; }
    return s / c;
  });
}
