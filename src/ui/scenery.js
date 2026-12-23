// The picture behind the main menu: a road running into sunset hills, with
// clouds drifting and a small rider crossing. Drawn as SVG, moved with CSS.
const SVG = `
<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="sc-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#101b2b"/><stop offset="0.45" stop-color="#1f3d5c"/>
      <stop offset="0.72" stop-color="#c2674a"/><stop offset="0.86" stop-color="#ffb23e"/>
    </linearGradient>
    <radialGradient id="sc-sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#fff3c4"/><stop offset="0.35" stop-color="#ffd27a"/><stop offset="1" stop-color="#ffb23e" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sc-road" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a3442"/><stop offset="1" stop-color="#151c26"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#sc-sky)"/>
  <g class="sc-stars" fill="#fff">
    <circle cx="140" cy="90" r="2"/><circle cx="420" cy="150" r="1.6"/><circle cx="700" cy="70" r="2.2"/><circle cx="980" cy="130" r="1.5"/>
    <circle cx="1240" cy="60" r="2"/><circle cx="1470" cy="170" r="1.7"/><circle cx="270" cy="230" r="1.4"/><circle cx="1120" cy="250" r="1.4"/>
  </g>
  <circle cx="1090" cy="640" r="250" fill="url(#sc-sun)"/>
  <circle cx="1090" cy="640" r="74" fill="#fff0bd"/>
  <g class="sc-clouds" fill="#ffd9a8" opacity="0.55">
    <g><ellipse cx="300" cy="420" rx="150" ry="24"/><ellipse cx="380" cy="402" rx="90" ry="20"/></g>
    <g><ellipse cx="1320" cy="360" rx="180" ry="26"/><ellipse cx="1240" cy="344" rx="100" ry="20"/></g>
    <g><ellipse cx="820" cy="300" rx="120" ry="18"/></g>
  </g>
  <path d="M0 640 L180 520 L330 610 L520 470 L720 620 L900 540 L1080 630 L1290 500 L1450 590 L1600 520 L1600 900 L0 900 Z" fill="#5a4a6a"/>
  <path d="M0 700 C200 610 380 650 560 690 C760 730 900 620 1100 660 C1300 700 1450 640 1600 670 L1600 900 L0 900 Z" fill="#33506a"/>
  <path d="M0 770 C260 700 460 760 700 750 C940 740 1160 690 1600 760 L1600 900 L0 900 Z" fill="#1f3a52"/>
  <path d="M760 900 C780 840 840 800 900 772 C950 750 1000 730 1040 716 L1052 716 C1030 734 1000 756 980 780 C940 826 930 860 940 900 Z" fill="url(#sc-road)"/>
  <path d="M850 900 C858 850 900 806 962 770 C990 752 1018 734 1046 716" fill="none" stroke="#ffb23e" stroke-width="5" stroke-dasharray="26 22" opacity="0.9"/>
  <path d="M0 838 C300 800 520 850 800 842 C1100 832 1300 800 1600 836 L1600 900 L0 900 Z" fill="#12222f"/>
</svg>`;

/** @param {string} vehicle  an emoji that faces left @returns {HTMLElement} a full-screen backdrop; put content above it */
export function createScenery(vehicle = '🚴') {
  const root = document.createElement('div');
  root.className = 'scenery';
  root.innerHTML = `${SVG}<div class="sc-rider" aria-hidden="true"><span>${vehicle}</span></div>`;
  return root;
}
