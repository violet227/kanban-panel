// The "export image" poster: the active board as it is shown right now (search and filters
// applied, collapsed lanes collapsed), under a header with the board name, date and numbers, on
// the theme's frosted background. main/exporter.js loads this page in a hidden window, calls
// render(payload), sizes the viewport to the returned size and captures it.
(function () {
  const D = window.KanbanDomain;
  const I = window.KanbanI18n;
  const { t } = I;
  const { el } = window.KanbanUI;
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const noop = () => {};
  const HANDLERS = { addCard: noop, openCard: noop, columnMenu: noop, laneMenu: noop, toggleLane: noop, rerender: noop };

  function stats(board, filter, timer, now) {
    const s = { total: 0, done: 0, today: 0, overdue: 0, tracked: 0 };
    for (const card of board.cards) {
      const col = D.columnOf(board, card.columnId);
      const done = !!(col && col.done);
      if (!D.matchesFilter(card, filter, now, done)) continue;
      s.total++;
      if (done) s.done++;
      const due = D.dueStatus(card, now, done);
      if (due === 'today') s.today++;
      if (due === 'overdue') s.overdue++;
      s.tracked += D.trackedMs(card, timer, now);
    }
    return s;
  }

  function stat(value, label, tone) {
    return el('div', { class: `stat${tone ? ` ${tone}` : ''}` },
      el('div', { class: 'stat-value' }, String(value)),
      el('div', { class: 'stat-label' }, label));
  }

  async function settle() {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await nextFrame();
    await nextFrame();
  }

  /** Lays the poster out; resolves with its size in CSS pixels. */
  async function render(payload) {
    const { state, filter, now } = payload;
    document.documentElement.dataset.theme = payload.theme === 'light' ? 'light' : 'dark';
    I.setLanguage(payload.lang);
    document.documentElement.lang = I.locale();

    const board = D.activeBoard(state);
    const s = stats(board, filter, state.timer, now);
    const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
    const filtered = !!(filter.query || filter.color || filter.due);
    const date = new Intl.DateTimeFormat(I.locale(), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' }).format(now);
    const stamp = new Intl.DateTimeFormat(I.locale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);

    const bar = el('span');
    bar.style.setProperty('--pct', `${pct}%`);
    const boardHost = el('div', { class: 'poster-board' });
    const poster = document.getElementById('poster');
    poster.replaceChildren(
      el('header', { class: 'poster-head' },
        el('div', { class: 'poster-heading' },
          el('div', { class: 'poster-kicker' },
            el('span', { class: 'poster-mark', 'aria-hidden': 'true' }, el('i'), el('i'), el('i')),
            t('export.kicker'),
            filtered ? el('span', { class: 'poster-tag' }, t('export.filtered')) : null),
          el('h1', { class: 'poster-title' }, board.name),
          el('div', { class: 'poster-date' }, date)),
        el('div', { class: 'poster-stats' },
          stat(s.total, t('export.cards')),
          stat(s.done, t('export.done'), 'ok'),
          stat(s.today, t('export.dueToday'), s.today ? 'warn' : ''),
          stat(s.overdue, t('export.overdue'), s.overdue ? 'danger' : ''),
          stat(D.formatDuration(s.tracked, I.getLanguage()), t('export.tracked')))),
      el('div', { class: 'poster-progress' },
        el('div', { class: 'poster-bar' }, bar),
        el('span', { class: 'poster-pct' }, t('export.progress', { pct }))),
      boardHost,
      el('footer', { class: 'poster-foot' },
        el('span', { class: 'poster-brand' }, 'Kanban Panel'),
        el('span', null, t('export.exportedAt', { time: stamp }))),
    );
    window.KanbanBoard.render(boardHost, state, { filter, now, timer: state.timer, handlers: HANDLERS, fun: !!(state.settings && state.settings.fun) });

    await settle();
    const r = poster.getBoundingClientRect();
    return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
  }

  window.KanbanExport = { render, settle };
})();
