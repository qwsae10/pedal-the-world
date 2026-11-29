// Small drawn icons, so menu buttons look the same on every device (emoji vary a lot).
const PATHS = {
  passport: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><circle cx="12" cy="10" r="3.2"/><path d="M8.5 16.5h7"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 5.5H5a3 3 0 0 0 3 4M16 5.5h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  gear: '<path d="M10.45 5.28 L10.66 2.49 L13.34 2.49 L13.55 5.28 L15.66 6.15 L17.78 4.33 L19.67 6.22 L17.85 8.34 L18.72 10.45 L21.51 10.66 L21.51 13.34 L18.72 13.55 L17.85 15.66 L19.67 17.78 L17.78 19.67 L15.66 17.85 L13.55 18.72 L13.34 21.51 L10.66 21.51 L10.45 18.72 L8.34 17.85 L6.22 19.67 L4.33 17.78 L6.15 15.66 L5.28 13.55 L2.49 13.34 L2.49 10.66 L5.28 10.45 L6.15 8.34 L4.33 6.22 L6.22 4.33 L8.34 6.15 Z"/><circle cx="12" cy="12" r="2.9"/>',
  riders: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="16.5" cy="8" r="2.4"/><path d="M15.5 13.2a4.6 4.6 0 0 1 5 4.8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.5-1.2 1-1.2 2"/><circle cx="12" cy="16.8" r="0.6" fill="currentColor"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  pause: '<path d="M9 5v14M15 5v14" stroke-width="3"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
};

/** @param {keyof typeof PATHS} name */
export function icon(name) {
  const span = document.createElement('span');
  span.className = 'icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">${PATHS[name] || ''}</svg>`;
  return span;
}
