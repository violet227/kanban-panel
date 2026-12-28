// Light / dark theme. Loaded in <head> so the palette is right before the first paint: the last
// choice is cached in localStorage (board.json arrives later over IPC and stays the source of
// truth; app.js re-applies it on load). "system" follows the Windows app mode, which Electron
// exposes as prefers-color-scheme, and updates live when the user flips it in Windows settings.
(function () {
  'use strict';
  const KEY = 'kanban-theme';
  const THEMES = ['system', 'dark', 'light'];
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'light';

  const effective = () => (preference === 'system' ? (media.matches ? 'dark' : 'light') : preference);

  function paint() {
    document.documentElement.dataset.theme = effective();
    window.dispatchEvent(new CustomEvent('kanban:theme', { detail: { preference, effective: effective() } }));
  }

  /** Sets the preference ('system' | 'dark' | 'light'); returns the theme actually shown. */
  function apply(next) {
    preference = THEMES.includes(next) ? next : 'light';
    try { localStorage.setItem(KEY, preference); } catch (e) { /* storage unavailable: still applies */ }
    paint();
    return effective();
  }

  media.addEventListener('change', () => { if (preference === 'system') paint(); });

  let cached = null;
  try { cached = localStorage.getItem(KEY); } catch (e) { /* first run */ }
  preference = THEMES.includes(cached) ? cached : 'light';
  document.documentElement.dataset.theme = effective();

  window.KanbanTheme = { THEMES, apply, effective, preference: () => preference };
})();
