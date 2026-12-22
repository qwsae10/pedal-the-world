// Screen router: one screen at a time, each with el and destroy().
import { el, button } from './dom.js';
import { createHomeScreen } from './home.js';
import { createRideScreen } from './rideScreen.js';
import { createSettingsScreen } from './settingsScreen.js';
import { createRidersScreen } from './ridersScreen.js';
import { createRecordsScreen } from './recordsScreen.js';
import { createPassportScreen } from './passportScreen.js';

/** Loading screen with an optional error and Retry button. */
export function createLoadingScreen(appName) {
  const status = el('p', { class: 'busy-text', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Loading…');
  const box = el('div', { class: 'loading-inner' }, el('h1', { class: 'app-name' }, appName), status);
  return {
    el: el('div', { class: 'screen loading' }, box),
    destroy() {},
    showError(message, onRetry) {
      box.replaceChildren(
        el('h1', { class: 'app-name' }, appName),
        el('div', { class: 'panel overlay-panel' },
          el('h2', {}, 'Something went wrong'), el('p', {}, message),
          el('div', { class: 'btn-row' }, button('Retry', onRetry, { cls: 'primary' }))));
    },
    showLoading() { box.replaceChildren(el('h1', { class: 'app-name' }, appName), status); },
  };
}

export function createApp(root) {
  let current = null;
  let ctx = null;
  let atHome = false;

  function show(screen) {
    if (current) current.destroy();
    current = screen;
    atHome = false;
    root.replaceChildren(screen.el);
    if (screen.focus) screen.focus();
  }
  const nav = {
    home: () => {
      show(createHomeScreen(ctx, nav));
      atHome = true;
      if (ctx.sync) ctx.sync.send();
      // The menu is the one safe place to restart onto a newer version.
      if (ctx.updater) ctx.updater.check();
    },
    /** minutes: length of the ride, 0 = no limit */
    ride: (minutes) => show(createRideScreen(ctx, minutes, nav)),
    settings: () => show(createSettingsScreen(ctx, nav)),
    riders: () => show(createRidersScreen(ctx, nav)),
    records: () => show(createRecordsScreen(ctx, nav)),
    passport: () => show(createPassportScreen(ctx, nav)),
  };
  return {
    show,
    nav,
    /** Called once everything is loaded. */
    ready(context) {
      ctx = context;
      // Android's back button: pause a ride, go home from any other screen, leave the app from home.
      if (ctx.sensor) ctx.sensor.setBackHandler(() => {
        if (atHome) return false;
        if (current && current.back) current.back(); else nav.home();
        return true;
      });
      nav.home();
    },
  };
}
