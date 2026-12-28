// App shell: loading and saving, the collapse/expand sequence, the topbar, board/column/lane
// menus, settings, inbox imports, undo/redo, the archive and repeat-rule views, and the Esc
// priority chain.
(function () {
  const D = window.KanbanDomain;
  const UI = window.KanbanUI;
  const I = window.KanbanI18n;
  const { t } = I;
  const api = window.kanbanAPI;
  const $ = (id) => document.getElementById(id);

  const appEl = $('app');
  const strip = $('strip');
  const stripText = $('strip-text');
  const panel = $('panel');
  const boardEl = $('board');
  const SAVE_DEBOUNCE_MS = 300;
  const PANEL_MOTION_FALLBACK_MS = 360;

  let state = null;
  let isExpanded = false;
  let modeBusy = false;
  let pendingMode = null;
  let saveTimer = null;
  let dirty = false;
  let lastDay = D.localDate(Date.now());
  const filter = { query: '', color: '', due: '' };
  const history = window.KanbanHistory.createHistory();

  const board = () => D.activeBoard(state);

  // ---------- persistence ----------

  /**
   * Marks the state changed: debounced save, then refresh what depends on it. Every change is an
   * undo step (opts.undo = its label, opts.undoKey = typing into the same field merges) unless
   * opts.history === false: the app changed it itself (timer logs, imports, archive, repeats).
   * Returns the undo entry, if one was made.
   */
  function commit(opts = {}) {
    let entry = null;
    if (state) {
      if (opts.history === false) history.sync(state);
      else entry = history.record(state, { label: opts.undo || t('undo.change'), key: opts.undoKey || null });
    }
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DEBOUNCE_MS);
    if (opts.board !== false) renderBoard();
    updateChrome();
    return entry;
  }

  // ---------- undo / redo ----------

  /** For toasts: an 撤销 button that undoes exactly this step. */
  const undoAction = (entry) => (entry ? { label: t('undo.action'), onClick: () => undo(entry) } : null);

  function afterHistory(entry, kind) {
    for (const b of state.boards) D.renumberAll(b);
    if (state.timer && !D.findCard(state, state.timer.cardId)) state.timer = null;
    commit({ history: false });
    window.KanbanTimer.sync(); // also redraws an open drawer (or closes it if its card is gone)
    if (window.KanbanDetail.isOpen()) window.KanbanDetail.render();
    window.dispatchEvent(new Event('kanban:history'));
    UI.toast(t(kind === 'undo' ? 'undo.done' : 'redo.done', { label: entry.label }), 4000,
      kind === 'undo' ? { label: t('redo.action'), onClick: () => redo() } : null);
  }

  function undo(entry) {
    if (!state || window.KanbanDnD.isDragging()) return;
    const done = history.undo(state, entry);
    if (done) afterHistory(done, 'undo');
    else UI.toast(t('undo.nothing'));
  }

  function redo() {
    if (!state || window.KanbanDnD.isDragging()) return;
    const done = history.redo(state);
    if (done) afterHistory(done, 'redo');
    else UI.toast(t('redo.nothing'));
  }

  // ---------- housekeeping: repeat rules and auto archive ----------

  /** Adds the repeat cards whose day has come and archives old done cards. Not undo steps. */
  function housekeeping() {
    if (!state) return;
    const now = Date.now();
    const made = D.runRecurring(state, now);
    const archived = D.autoArchive(state, now);
    if (!made.length && !archived.length) return;
    commit({ history: false });
    if (window.KanbanDetail.isOpen()) window.KanbanDetail.render();
    if (made.length === 1) UI.toast(t('repeat.made', { title: made[0].card.title }), 4000);
    else if (made.length) UI.toast(t('repeat.madeMany', { n: made.length }), 4000);
    else UI.toast(t('archive.autoDone', { n: archived.length, days: state.settings.archiveDays }), 4000);
  }

  async function saveNow() {
    clearTimeout(saveTimer);
    if (!dirty) return true;
    dirty = false;
    try {
      await api.saveState(state);
      return true;
    } catch (e) {
      dirty = true;
      UI.toast(t('toast.saveFailed', { msg: e.message }));
      return false;
    }
  }

  // ---------- rendering ----------

  const handlers = {
    addCard(columnId, swimlaneId, title) {
      D.addCard(board(), { title, columnId, swimlaneId }, Date.now());
      commit({ undo: t('undo.addCard') });
    },
    openCard: (id) => window.KanbanDetail.open(id),
    columnMenu,
    laneMenu,
    toggleLane(laneId) {
      const lane = board().swimlanes.find((l) => l.id === laneId);
      D.updateSwimlane(board(), laneId, { collapsed: !lane.collapsed });
      commit({ history: false }); // folding is a view, not an edit
    },
    rerender: () => renderBoard(),
  };

  function renderBoard() {
    if (!state) return;
    window.KanbanBoard.render(boardEl, state, { filter, now: Date.now(), timer: state.timer, handlers, fun: !!state.settings.fun });
  }

  /** Cards on the active board that are due today or overdue. */
  function dueCards() {
    const now = Date.now();
    const b = board();
    return b.cards.filter((c) => {
      const col = D.columnOf(b, c.columnId);
      const s = D.dueStatus(c, now, !!(col && col.done));
      return s === 'overdue' || s === 'today';
    });
  }

  /** Strip text, the strip's mini clothesline, timer chip, board name, pin button. */
  function updateChrome() {
    if (!state) return;
    const label = window.KanbanTimer.label(Date.now());
    const chip = $('timer-chip');
    const due = dueCards();
    const fun = !!state.settings.fun;
    const timer = state.timer;
    // A pomodoro hangs a tomato on the strip's line: it swings while you work, rests on a break.
    const charm = fun && timer && timer.kind === 'pomodoro' ? (timer.phase === 'work' ? 'swing' : 'rest') : null;
    strip.classList.toggle('fun', fun);
    if (fun) window.KanbanFun.paintStrip($('strip-line'), { squares: due.map((c) => c.color), charm });
    if (label) {
      stripText.textContent = charm ? label.text.replace(/^🍅\s*/u, '') : label.text;
      chip.textContent = label.text;
      chip.classList.toggle('is-break', label.isBreak);
      chip.hidden = false;
    } else {
      const n = due.length;
      stripText.textContent = n ? t('strip.dueToday', { n }) : t('strip.board');
      chip.hidden = true;
    }
    $('board-name').textContent = board().name;
    $('pin-btn').setAttribute('aria-pressed', String(!!state.settings.pinned));
    updateThemeButton();
  }

  function updateThemeButton() {
    const T = window.KanbanTheme;
    const shown = T.effective();
    const btn = $('theme-btn');
    btn.textContent = shown === 'dark' ? '☾' : '☀';
    const name = t(`theme.${shown}`);
    const current = T.preference() === 'system' ? t('theme.followingSystem', { name }) : name;
    btn.title = t('theme.title', { current, next: t(`theme.${shown === 'dark' ? 'light' : 'dark'}`) });
  }

  function setTheme(preference) {
    state.settings.theme = preference;
    window.KanbanTheme.apply(preference);
    commit({ board: false });
  }

  function onTick() {
    updateChrome();
    const t = state.timer;
    if (t) {
      const chip = boardEl.querySelector(`.card[data-card="${CSS.escape(t.cardId)}"] .chip.running`);
      if (chip) chip.textContent = `${t.kind === 'stopwatch' ? '⏱' : '🍅'} ${D.formatClock(D.timerDisplayMs(t, Date.now()))}`;
    }
    window.KanbanDetail.tick();
  }

  // ---------- collapse / expand (TO-DO Panel sequence) ----------

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function waitPanelTransition() {
    if (reducedMotion()) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        panel.removeEventListener('transitionend', onEnd);
        resolve();
      };
      const onEnd = (e) => { if (e.target === panel && e.propertyName === 'clip-path') finish(); };
      panel.addEventListener('transitionend', onEnd);
      setTimeout(finish, PANEL_MOTION_FALLBACK_MS);
    });
  }

  function setPanelAccessible(open) {
    panel.inert = !open;
    panel.setAttribute('aria-hidden', String(!open));
    strip.setAttribute('aria-expanded', String(open));
    strip.tabIndex = open ? -1 : 0;
  }

  async function setMode(expanded) {
    if (modeBusy) {
      pendingMode = expanded;
      return;
    }
    if (expanded === isExpanded) return;
    modeBusy = true;
    isExpanded = expanded;
    try {
      if (expanded) {
        renderBoard();
        appEl.classList.remove('collapsed', 'closing');
        appEl.classList.add('opening');
        // Make sure the transparent strip is really on screen before the window grows, or the
        // old opaque strip gets stretched for a frame.
        await nextFrame();
        await nextFrame();
        await api.setMode('expanded');
        await nextFrame();
        await nextFrame();
        appEl.classList.remove('opening');
        appEl.classList.add('expanded');
        setPanelAccessible(true);
      } else {
        window.KanbanDnD.cancel();
        while (UI.hasOverlay()) UI.closeTop();
        if (document.activeElement) document.activeElement.blur();
        setPanelAccessible(false);
        appEl.classList.remove('expanded');
        appEl.classList.add('closing');
        await waitPanelTransition();
        await api.setMode('collapsed');
        appEl.classList.remove('closing');
        appEl.classList.add('collapsed');
        saveNow();
      }
    } finally {
      modeBusy = false;
      const next = pendingMode;
      pendingMode = null;
      if (next !== null && next !== isExpanded) setMode(next);
    }
  }

  // ---------- menus ----------

  function boardMenu(anchor) {
    const items = state.boards.map((b) => ({
      label: b.name,
      active: b.id === state.activeBoardId,
      onClick: () => {
        state.activeBoardId = b.id;
        window.KanbanDetail.close();
        commit({ history: false });
      },
    }));
    items.push({ sep: true },
      { label: t('repeat.manage', { n: board().recurring.length }), onClick: openRepeats },
      { sep: true },
      { label: t('board.new'), onClick: async () => {
        const names = I.boardDefaults();
        const name = await UI.prompt({ title: t('board.newTitle'), label: t('board.newLabel', { columns: names.columns.join(t('ui.listSep')) }), placeholder: t('board.namePlaceholder') });
        if (name && name.trim()) {
          D.addBoard(state, name, names);
          commit({ undo: t('undo.board') });
        }
      } },
      { label: t('board.renameMenu'), onClick: async () => {
        const name = await UI.prompt({ title: t('board.renameTitle'), value: board().name });
        if (name && name.trim()) {
          board().name = name.trim().slice(0, 60);
          commit({ undo: t('undo.board') });
        }
      } },
      { label: t('board.deleteMenu'), danger: true, disabled: state.boards.length <= 1, onClick: async () => {
        const b = board();
        const ok = await UI.confirm({ title: t('board.deleteTitle'), text: t('board.deleteText', { name: b.name, n: b.cards.length }), okText: t('ui.delete'), danger: true });
        if (ok) {
          D.deleteBoard(state, b.id);
          window.KanbanDetail.close();
          const entry = commit({ undo: t('undo.deleteBoard') });
          window.KanbanTimer.sync();
          UI.toast(t('deleted.board', { name: b.name }), 6000, undoAction(entry));
        }
      } });
    UI.openMenu(anchor, items);
  }

  function columnMenu(columnId, anchor) {
    const b = board();
    const col = D.columnOf(b, columnId);
    const index = b.columns.indexOf(col);
    const edited = () => commit({ undo: t('undo.column') });
    const count = D.columnCount(b, columnId);
    UI.openMenu(anchor, [
      { label: t('ui.rename'), onClick: async () => {
        const name = await UI.prompt({ title: t('col.renameTitle'), value: col.name });
        if (name && name.trim()) { D.updateColumn(b, columnId, { name }, Date.now()); edited(); }
      } },
      { label: col.wipLimit ? t('col.wipMenu', { n: col.wipLimit }) : t('col.wipSet'), onClick: async () => {
        const v = await UI.prompt({ title: t('col.wipTitle'), label: t('col.wipLabel'), value: String(col.wipLimit || 0), type: 'number' });
        if (v != null) { D.updateColumn(b, columnId, { wipLimit: v }, Date.now()); edited(); }
      } },
      { label: col.done ? t('col.unmarkDone') : t('col.markDone'), onClick: () => { D.updateColumn(b, columnId, { done: !col.done }, Date.now()); edited(); } },
      { label: t('col.moveLeft'), disabled: index === 0, onClick: () => { D.moveItem(b.columns, columnId, index - 1); edited(); } },
      { label: t('col.moveRight'), disabled: index === b.columns.length - 1, onClick: () => { D.moveItem(b.columns, columnId, index + 1); edited(); } },
      col.done ? { label: t('archive.column', { n: count }), disabled: !count, onClick: () => {
        const n = D.archiveColumn(state, b, columnId, Date.now());
        const entry = commit({ undo: t('undo.archiveColumn') });
        window.KanbanTimer.sync();
        UI.toast(t('archive.columnDone', { n }), 6000, undoAction(entry));
      } } : null,
      { sep: true },
      { label: t('col.delete'), danger: true, disabled: b.columns.length <= 1, onClick: () => {
        if (D.columnCount(b, columnId) > 0) {
          UI.toast(t('col.notEmpty'));
          return;
        }
        D.deleteColumn(b, columnId);
        const entry = commit({ undo: t('undo.deleteColumn') });
        UI.toast(t('deleted.column', { name: col.name }), 6000, undoAction(entry));
      } },
    ].filter(Boolean));
  }

  function laneMenu(laneId, anchor) {
    const b = board();
    const lane = b.swimlanes.find((l) => l.id === laneId);
    const index = b.swimlanes.indexOf(lane);
    UI.openMenu(anchor, [
      { label: t('ui.rename'), onClick: async () => {
        const name = await UI.prompt({ title: t('lane.renameTitle'), value: lane.name });
        if (name && name.trim()) { D.updateSwimlane(b, laneId, { name }); commit({ undo: t('undo.lane') }); }
      } },
      { label: t('lane.moveUp'), disabled: index === 0, onClick: () => { D.moveItem(b.swimlanes, laneId, index - 1); commit({ undo: t('undo.lane') }); } },
      { label: t('lane.moveDown'), disabled: index === b.swimlanes.length - 1, onClick: () => { D.moveItem(b.swimlanes, laneId, index + 1); commit({ undo: t('undo.lane') }); } },
      { sep: true },
      { label: t('lane.deleteMenu'), danger: true, disabled: b.swimlanes.length <= 1, onClick: async () => {
        const target = b.swimlanes.find((l) => l.id !== laneId);
        const n = b.cards.filter((c) => c.swimlaneId === laneId).length;
        const ok = await UI.confirm({ title: t('lane.deleteTitle'), text: n ? t('lane.deleteMoves', { lane: lane.name, n, target: target.name }) : t('lane.deleteEmpty', { lane: lane.name }), okText: t('ui.delete'), danger: true });
        if (ok) {
          D.deleteSwimlane(b, laneId, Date.now());
          const entry = commit({ undo: t('undo.deleteLane') });
          UI.toast(t('deleted.lane', { name: lane.name }), 6000, undoAction(entry));
        }
      } },
    ]);
  }

  async function openSettings() {
    const info = await api.getInfo();
    const p = state.settings.pomodoro;
    const fields = {};
    const numberField = (key, label, min, max) => {
      fields[key] = UI.el('input', { class: 'input', type: 'number', min: String(min), max: String(max), props: { value: String(p[key]) } });
      return [UI.el('label', { class: 'muted' }, label), fields[key]];
    };
    const T = window.KanbanTheme;
    const themeSelect = UI.el('select', { class: 'input select', title: t('settings.appearance'), dataset: { role: 'theme' } },
      T.THEMES.map((x) => UI.el('option', { value: x }, t(`theme.${x}`))));
    themeSelect.value = state.settings.theme;
    themeSelect.addEventListener('change', () => T.apply(themeSelect.value)); // live preview
    const langSelect = UI.el('select', { class: 'input select', title: 'Language', dataset: { role: 'language' } },
      I.LANGS.map((x) => UI.el('option', { value: x }, t(`lang.${x}`))));
    langSelect.value = state.settings.language;
    const archiveDays = UI.el('input', { class: 'input', type: 'number', min: '0', max: '365', id: 'archive-days', dataset: { role: 'archive-days' }, props: { value: String(state.settings.archiveDays) } });
    const funToggle = UI.el('input', { class: 'toggle', type: 'checkbox', id: 'fun-toggle', title: t('settings.funHint'), dataset: { role: 'fun' }, props: { checked: !!state.settings.fun } });
    const result = await UI.dialog((close) => [
      UI.el('div', { class: 'dialog-title' }, t('settings.title')),
      UI.el('div', { class: 'settings-grid' },
        UI.el('label', { class: 'muted' }, t('settings.language')), langSelect,
        UI.el('label', { class: 'muted' }, t('settings.appearance')), themeSelect,
        UI.el('label', { class: 'muted', for: 'fun-toggle', title: t('settings.funHint') }, t('settings.fun')), funToggle,
        numberField('work', t('settings.work'), 1, 180),
        numberField('short', t('settings.short'), 1, 60),
        numberField('long', t('settings.long'), 1, 120),
        numberField('longEvery', t('settings.longEvery'), 1, 12),
        UI.el('label', { class: 'muted', for: 'archive-days' }, t('settings.archiveDays')), archiveDays),
      UI.el('div', { class: 'muted' }, t(info.shortcutOk ? 'settings.shortcut' : 'settings.shortcutTaken', { key: info.shortcut })),
      UI.el('div', null, UI.el('div', { class: 'muted' }, t('settings.dataDir')), UI.el('div', { class: 'path' }, info.dataDir)),
      UI.el('div', null, UI.el('div', { class: 'muted' }, t('settings.inboxDir')), UI.el('div', { class: 'path' }, info.inboxDir)),
      UI.el('div', { class: 'dialog-actions' },
        UI.el('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => api.openData('workspace') } }, t('settings.openData')),
        UI.el('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => api.openData('inbox') } }, t('settings.openInbox')),
        UI.el('button', { class: 'btn btn-primary', type: 'button', on: { click: () => close(true) } }, t('ui.save'))),
    ]);
    if (!result) {
      T.apply(state.settings.theme); // cancelled: undo the preview
      return;
    }
    state.settings.theme = themeSelect.value;
    T.apply(state.settings.theme);
    if (funToggle.checked !== !!state.settings.fun) {
      state.settings.fun = funToggle.checked;
      renderBoard();
    }
    if (langSelect.value !== state.settings.language) {
      state.settings.language = langSelect.value;
      applyLanguage();
      UI.toast(t('settings.restartHint'), 4000);
    }
    const next = {};
    for (const [key, input] of Object.entries(fields)) next[key] = Number(input.value);
    state.settings.pomodoro = D.normalizeState({ ...state, settings: { pomodoro: next } }).settings.pomodoro;
    const days = Math.round(Number(archiveDays.value));
    if (Number.isFinite(days) && days >= 0 && days <= 365) state.settings.archiveDays = days;
    commit({ board: false });
    window.KanbanTimer.sync();
    housekeeping(); // a shorter archive period applies right away
  }

  // ---------- language ----------

  /** Puts state.settings.language on everything that is already on screen. */
  function paintLanguage() {
    I.setLanguage(state.settings.language);
    document.documentElement.lang = I.locale();
    I.applyStatic(document);
    api.setLanguage(state.settings.language); // tray menu, notifications, save dialog
  }

  function applyLanguage() {
    paintLanguage();
    renderBoard();
    if (window.KanbanDetail.isOpen()) window.KanbanDetail.render();
    window.KanbanTimer.sync(); // re-arms the alarm with its text in the new language
    commit({ board: false });
  }

  // ---------- export image ----------

  /** What the poster needs: the active board as shown now (filters included), theme, language. */
  function exportPayload() {
    const b = board();
    const timer = state.timer && b.cards.some((c) => c.id === state.timer.cardId) ? state.timer : null;
    return {
      state: { version: state.version, activeBoardId: b.id, boards: [{ ...b, archive: [] }], settings: state.settings, timer },
      filter: { ...filter },
      theme: window.KanbanTheme.effective(),
      lang: I.getLanguage(),
      now: Date.now(),
    };
  }

  async function exportImage(target) {
    try {
      if (target === 'file') {
        const chosen = await api.exportChooseFile(board().name);
        if (!chosen) return; // dialog cancelled
      }
      UI.toast(t('export.working'), 30000);
      const res = await api.exportImage(exportPayload(), target);
      UI.toast(target === 'clipboard' ? t('export.copied') : t('export.saved', { name: res.name }), 5000);
    } catch (e) {
      UI.toast(t('export.failed', { msg: e.message }), 6000);
    }
  }

  function exportMenu(anchor) {
    UI.openMenu(anchor, [
      { label: t('export.save'), onClick: () => exportImage('file') },
      { label: t('export.copy'), onClick: () => exportImage('clipboard') },
    ]);
  }

  // ---------- archive view ----------

  /** 12/16, or 2025/12/16 for another year. */
  function shortDay(ts) {
    if (!ts) return '';
    const d = D.localDate(ts);
    const [y, m, day] = d.split('-').map(Number);
    return y === new Date().getFullYear() ? `${m}/${day}` : `${y}/${m}/${day}`;
  }

  const ARCHIVE_SHOWN = 200;

  function openArchive() {
    const boardId = board().id;
    const current = () => state.boards.find((b) => b.id === boardId) || board();
    let query = '';
    const search = UI.el('input', { class: 'input', type: 'search', placeholder: t('archive.search'), autocomplete: 'off', dataset: { role: 'archive-search' } });
    const summary = UI.el('div', { class: 'muted archive-summary' });
    const list = UI.el('div', { class: 'archive-list', role: 'list' });

    function row(b, card) {
      const col = D.columnOf(b, card.columnId);
      const lane = b.swimlanes.find((l) => l.id === card.swimlaneId);
      const restore = () => {
        const back = D.restoreCard(b, card.id, Date.now());
        const entry = commit({ undo: t('undo.restoreCard') });
        paint();
        UI.toast(t('archive.restored', { column: (D.columnOf(b, back.columnId) || {}).name || '' }), 5000, undoAction(entry));
      };
      const remove = () => {
        D.deleteArchived(b, card.id);
        const entry = commit({ undo: t('undo.deleteArchived') });
        paint();
        UI.toast(t('deleted.card', { title: card.title }), 6000, undoAction(entry));
      };
      return UI.el('div', { class: 'archive-item', role: 'listitem', dataset: { card: card.id } },
        UI.el('span', { class: 'dot', 'data-color': card.color, 'aria-hidden': 'true' }),
        UI.el('div', { class: 'archive-main' },
          UI.el('div', { class: 'archive-title' }, card.title),
          UI.el('div', { class: 'archive-meta' }, t('archive.where', {
            lane: b.swimlanes.length > 1 && lane ? `${lane.name} / ` : '',
            column: col ? col.name : '',
            done: card.completedAt ? shortDay(card.completedAt) : t('archive.notDone'),
            archived: shortDay(card.archivedAt),
          }))),
        UI.el('button', { class: 'btn', type: 'button', dataset: { role: 'restore' }, on: { click: restore } }, t('archive.restore')),
        UI.el('button', { class: 'btn btn-ghost archive-delete', type: 'button', title: t('archive.delete'), 'aria-label': t('archive.delete'), on: { click: remove } }, '×'));
    }

    function paint() {
      const b = current();
      const hits = D.searchArchive(b, query);
      const days = state.settings.archiveDays;
      summary.textContent = `${query ? t('archive.matches', { n: hits.length }) : t('archive.count', { n: b.archive.length })} · ${days ? t('archive.auto', { n: days }) : t('archive.autoOff')}`;
      const rows = hits.slice(0, ARCHIVE_SHOWN).map((c) => row(b, c));
      if (!hits.length) rows.push(UI.el('div', { class: 'empty-hint' }, b.archive.length ? t('archive.noMatch') : t('archive.empty')));
      if (hits.length > ARCHIVE_SHOWN) rows.push(UI.el('div', { class: 'empty-hint' }, t('archive.more', { n: hits.length - ARCHIVE_SHOWN })));
      list.replaceChildren(...rows);
    }

    let searchTimer = null;
    search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { query = search.value; paint(); }, 100);
    });
    window.addEventListener('kanban:history', paint); // an undo from the toast
    paint();
    UI.dialog((close) => [
      UI.el('div', { class: 'dialog-head' },
        UI.el('div', { class: 'dialog-title' }, t('archive.title', { board: current().name })),
        UI.el('button', { class: 'btn btn-icon', type: 'button', title: t('archive.close'), on: { click: () => close(null) } }, '×')),
      search, summary, list,
    ], { class: 'dialog-wide' }).then(() => window.removeEventListener('kanban:history', paint));
  }

  // ---------- repeat rules view ----------

  function openRepeats() {
    const boardId = board().id;
    const current = () => state.boards.find((b) => b.id === boardId) || board();
    const list = UI.el('div', { class: 'archive-list', role: 'list' });
    let closeDialog = () => {};

    function paint() {
      const b = current();
      const today = D.localDate(Date.now());
      const rows = b.recurring.map((rule) => {
        const card = b.cards.find((c) => c.id === rule.lastCardId);
        const col = D.columnOf(b, rule.columnId);
        const next = D.nextOccurrence(rule, D.addDays(rule.lastRun || today, 1));
        const stop = () => {
          D.deleteRule(b, rule.id);
          const entry = commit({ undo: t('undo.stopRepeat') });
          paint();
          if (window.KanbanDetail.isOpen()) window.KanbanDetail.render();
          UI.toast(t('undo.stopRepeat'), 6000, undoAction(entry));
        };
        return UI.el('div', { class: 'archive-item', role: 'listitem', dataset: { rule: rule.id } },
          UI.el('span', { class: 'dot', 'data-color': rule.template.color, 'aria-hidden': 'true' }),
          UI.el('div', { class: 'archive-main' },
            UI.el('div', { class: 'archive-title' }, card ? card.title : rule.template.title),
            UI.el('div', { class: 'archive-meta' }, [I.repeatLabel(rule), next ? t('repeat.nextOn', { date: I.dayLabel(next) }) : '', col ? t('repeat.into', { column: col.name }) : ''].filter(Boolean).join(' · '))),
          card ? UI.el('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => { closeDialog(); window.KanbanDetail.open(card.id); } } }, t('repeat.openCard')) : null,
          UI.el('button', { class: 'btn', type: 'button', dataset: { role: 'stop-repeat' }, on: { click: stop } }, t('repeat.stop')));
      });
      if (!rows.length) rows.push(UI.el('div', { class: 'empty-hint' }, t('repeat.manageEmpty')));
      list.replaceChildren(...rows);
    }

    window.addEventListener('kanban:history', paint);
    paint();
    UI.dialog((close) => {
      closeDialog = () => close(null);
      return [
        UI.el('div', { class: 'dialog-head' },
          UI.el('div', { class: 'dialog-title' }, t('repeat.manageTitle', { board: current().name })),
          UI.el('button', { class: 'btn btn-icon', type: 'button', title: t('archive.close'), on: { click: () => close(null) } }, '×')),
        UI.el('div', { class: 'muted' }, t('repeat.manageHint')),
        list,
      ];
    }, { class: 'dialog-wide' }).then(() => window.removeEventListener('kanban:history', paint));
  }

  // ---------- inbox ----------

  async function onInboxImport(job) {
    const report = D.mergeInboxImport(state, job.payload, { fileHash: job.hash, now: Date.now() });
    history.sync(state); // imported cards are not an undo step
    if (report.imported.length) {
      dirty = true;
      if (!(await saveNow())) return; // not acknowledged: the file stays and is retried
      renderBoard();
      updateChrome();
      UI.toast(t('inbox.added', { n: report.imported.length }));
    }
    await api.inboxAck(job.token, report);
  }

  // ---------- wiring ----------

  // <select> pickers are drawn in the page (appearance: base-select) and close themselves on Esc.
  // The main process relays Esc as well, so that relay must not also close the dialog or panel
  // behind the picker. The relay and the key event can arrive in either order.
  let pickerEscAt = 0;
  const selectPickerOpen = () => {
    try { return !!document.querySelector('select:open'); } catch (e) { return false; }
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selectPickerOpen()) pickerEscAt = Date.now();
  }, true);

  // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z): board undo and redo. Inside a text field they stay the field's
  // own text undo; while a dialog is open they do nothing.
  const typing = (n) => n instanceof Element && (n.isContentEditable || n.tagName === 'TEXTAREA'
    || (n.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|color)$/i.test(n.type)));
  document.addEventListener('keydown', (e) => {
    if (!isExpanded || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.code === 'KeyZ' ? 'z' : e.code === 'KeyY' ? 'y' : e.key.toLowerCase();
    const isUndo = key === 'z' && !e.shiftKey;
    const isRedo = key === 'y' || (key === 'z' && e.shiftKey);
    if (!isUndo && !isRedo) return;
    if (typing(e.target) || document.querySelector('#overlay-layer .scrim')) return;
    e.preventDefault();
    if (isUndo) undo();
    else redo();
  });

  function wire() {
    strip.addEventListener('click', () => setMode(true));
    $('collapse-btn').addEventListener('click', () => setMode(false));
    document.querySelectorAll('[data-collapse-zone]').forEach((zone) => zone.addEventListener('click', () => setMode(false)));
    $('board-btn').addEventListener('click', (e) => boardMenu(e.currentTarget));
    $('add-column').addEventListener('click', async () => {
      const name = await UI.prompt({ title: t('col.addTitle'), placeholder: t('col.namePlaceholder') });
      if (name && name.trim()) { D.addColumn(board(), name); commit({ undo: t('undo.column') }); }
    });
    $('add-lane').addEventListener('click', async () => {
      const b = board();
      const label = b.swimlanes.length === 1 ? t('lane.addLabel', { lane: b.swimlanes[0].name }) : null;
      const name = await UI.prompt({ title: t('lane.addTitle'), label, placeholder: t('lane.namePlaceholder') });
      if (name && name.trim()) { D.addSwimlane(b, name); commit({ undo: t('undo.lane') }); }
    });
    $('pin-btn').addEventListener('click', () => {
      state.settings.pinned = !state.settings.pinned;
      api.setPinned(state.settings.pinned);
      UI.toast(state.settings.pinned ? t('pin.on') : t('pin.off'));
      commit({ board: false });
    });
    $('theme-btn').addEventListener('click', () => setTheme(window.KanbanTheme.effective() === 'dark' ? 'light' : 'dark'));
    window.addEventListener('kanban:theme', updateThemeButton); // also fires when Windows flips mode
    $('settings-btn').addEventListener('click', openSettings);
    $('export-btn').addEventListener('click', (e) => exportMenu(e.currentTarget));
    $('archive-btn').addEventListener('click', openArchive);
    $('timer-chip').addEventListener('click', () => {
      if (state.timer) window.KanbanDetail.open(state.timer.cardId);
    });

    let searchTimer = null;
    $('search').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { filter.query = e.target.value; renderBoard(); }, 120);
    });
    const colorSelect = $('filter-color');
    const dot = (c) => UI.el('span', { class: c ? 'dot' : 'dot dot-all', 'data-color': c || null, 'aria-hidden': 'true' });
    const label = (key) => UI.el('span', { 'data-i18n': key }, t(key));
    colorSelect.append(UI.el('option', { value: '' }, dot(''), label('top.allColors')));
    for (const c of D.COLORS.filter((x) => x !== 'none')) colorSelect.append(UI.el('option', { value: c }, dot(c), label(`color.${c}`)));
    colorSelect.addEventListener('change', (e) => { filter.color = e.target.value; renderBoard(); });
    $('filter-due').addEventListener('change', (e) => { filter.due = e.target.value; renderBoard(); });

    window.KanbanDnD.attach(boardEl, {
      scroller: boardEl,
      onClick: (id) => window.KanbanDetail.open(id),
      onDrop: (cardId, columnId, laneId, index) => {
        if (D.moveCard(board(), cardId, columnId, laneId, index, Date.now())) commit({ undo: t('undo.moveCard') });
      },
    });
    window.addEventListener('kanban:rerender', renderBoard);

    api.onRequestCollapse(() => setMode(false));
    api.onRequestExpand(() => setMode(true));
    api.onEscape(() => {
      if (window.KanbanDnD.cancel()) return;
      if (selectPickerOpen() || Date.now() - pickerEscAt < 400) return; // the picker closes itself
      if (UI.closeTop()) return;
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) {
        a.blur();
        return;
      }
      if (isExpanded) setMode(false);
    });
    api.onTimerDue(() => window.KanbanTimer.handleDue(true));
    api.onInboxImport(onInboxImport);
    api.onSetPinned((value) => {
      state.settings.pinned = !!value;
      api.setPinned(state.settings.pinned);
      commit({ board: false });
    });
    api.onFlush(async () => {
      await saveNow();
      await api.stateFlushed();
    });

    // Due-date colours change at midnight; repeat cards and auto archive are checked every minute.
    setInterval(() => {
      housekeeping();
      const today = D.localDate(Date.now());
      if (today !== lastDay) {
        lastDay = today;
        renderBoard();
        updateChrome();
      }
    }, 60000);
  }

  async function init() {
    const raw = await api.loadState();
    state = D.normalizeState(raw);
    if (!raw) dirty = true;
    paintLanguage(); // before anything renders text
    history.sync(state);
    wire();
    window.KanbanDetail.init({ getState: () => state, commit, undo, timer: window.KanbanTimer, api });
    window.KanbanTimer.init({ getState: () => state, commit, api, onTick });
    api.setPinned(state.settings.pinned);
    window.KanbanTheme.apply(state.settings.theme);
    housekeeping(); // repeat cards due today, cards done long ago: before the first paint
    renderBoard();
    updateChrome();
    await saveNow();
    await api.inboxReady();
    document.body.dataset.ready = 'true';
  }

  // Static text in the language from the URL right away; init() repaints from board.json.
  document.documentElement.lang = I.locale();
  I.applyStatic(document);
  stripText.textContent = t('strip.board');

  // Exposed for the smoke test and for debugging from DevTools.
  window.KanbanApp = { getState: () => state, setMode, commit, saveNow, isExpanded: () => isExpanded, exportPayload, undo, redo, housekeeping, openArchive, openRepeats, canUndo: () => history.canUndo() };

  init();
})();
