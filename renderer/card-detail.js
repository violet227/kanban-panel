// Card detail drawer: title, colour, due date, repeat, description, subtasks, timer and time log.
// Edits commit as you type (the app debounces the save); the drawer re-renders itself only for
// structural changes so focus is not lost mid-edit. Every edit is an undo step; typing into the
// title or description is merged into one step per field.
(function () {
  const D = window.KanbanDomain;
  const UI = window.KanbanUI;
  const I = window.KanbanI18n;
  const tr = I.t; // `t` is the running timer throughout this file
  const { el } = UI;
  const dur = (ms) => D.formatDuration(ms, I.getLanguage());

  let ctx = null; // { getState, commit, undo, timer, api }
  let cardId = null;
  let removeCloser = null;
  let datePickerOpen = false;
  const drawer = () => document.getElementById('drawer');

  function init(context) {
    ctx = context;
    document.addEventListener('pointerdown', onOutsidePointer, true);
  }

  // A press on blank space outside the drawer closes it: board background, cells, column and lane
  // headers. Controls keep it open (search, filters, pin, "+ 添加卡片"…), a card opens that card
  // instead, and menus / dialogs (e.g. the delete confirmation) are part of the edit.
  // Capture phase: runs before the press moves focus or starts anything else.
  const KEEP_OPEN = '#drawer, #overlay-layer, .card, button, input, textarea, select, a, label';
  function onOutsidePointer(e) {
    if (!cardId || e.button !== 0 || !(e.target instanceof Element)) return;
    if (e.target.closest(KEEP_OPEN)) return;
    // A press on a scrollbar (e.g. scrolling to the columns behind the drawer) is not "blank".
    if (e.offsetX >= e.target.clientWidth || e.offsetY >= e.target.clientHeight) return;
    close();
  }

  // Subtask texts save on 'change', which only fires on blur. Removing a focused input fires no
  // blur, so blur it first; otherwise closing or switching mid-edit would drop the edit.
  function flushEdits() {
    const active = document.activeElement;
    if (active && drawer().contains(active)) active.blur();
  }

  function current() {
    const hit = cardId && D.findCard(ctx.getState(), cardId);
    return hit || null;
  }

  function open(id) {
    if (cardId && cardId !== id) flushEdits();
    cardId = id;
    if (!removeCloser) removeCloser = UI.pushCloser(close);
    render();
  }

  function close() {
    if (cardId) flushEdits();
    endDatePicker();
    cardId = null;
    drawer().hidden = true;
    drawer().replaceChildren();
    if (removeCloser) removeCloser();
    removeCloser = null;
  }

  // The native date picker is a popup outside the page; while it is open the window loses
  // focus, which must not collapse the panel.
  function beginDatePicker() {
    if (datePickerOpen) return;
    datePickerOpen = true;
    ctx.api.transient(true);
  }
  function endDatePicker() {
    if (!datePickerOpen) return;
    datePickerOpen = false;
    ctx.api.transient(false);
  }

  /** key: merge typing into one undo step (title / description). */
  function update(patch, rerender, key) {
    const hit = current();
    if (!hit) return;
    D.updateCard(hit.board, hit.card.id, patch, Date.now());
    ctx.commit({ undo: tr('undo.editCard'), undoKey: key ? `card:${hit.card.id}:${key}` : null });
    if (rerender) render();
  }

  const undoAction = (entry) => (entry ? { label: tr('undo.action'), onClick: () => ctx.undo(entry) } : null);

  /** Repeat: 不重复 / 每天 / 工作日 / 每周 (pick the days) / 每月 (pick the day). */
  function repeatSection(board, card) {
    const rule = D.ruleOf(board, card);
    const today = D.localDate(Date.now());
    const select = el('select', { class: 'input select repeat-select', dataset: { role: 'repeat' }, title: tr('detail.repeat') },
      ['none', ...D.REPEAT_FREQS].map((f) => el('option', { value: f }, tr(`repeat.${f}`))));
    select.value = rule ? rule.freq : 'none';
    const apply = (spec) => {
      const hit = current();
      if (!hit) return;
      D.setRepeat(hit.board, hit.card.id, spec, Date.now());
      ctx.commit({ undo: tr(spec ? 'undo.repeat' : 'undo.stopRepeat') });
      render();
    };
    select.addEventListener('change', () => {
      if (select.value === 'none') return apply(null);
      const from = card.dueDate || today;
      apply({
        freq: select.value,
        days: rule && rule.days.length ? rule.days : [D.isoWeekday(from)],
        monthDay: rule && rule.monthDay ? rule.monthDay : Number(from.slice(8)),
      });
    });
    const parts = [el('div', { class: 'row' }, select)];
    if (rule && rule.freq === 'weekly') {
      parts.push(el('div', { class: 'weekdays', role: 'group' }, [1, 2, 3, 4, 5, 6, 7].map((d) => el('button', {
        class: 'wd-btn', type: 'button', 'aria-pressed': String(rule.days.includes(d)), dataset: { day: String(d) },
        on: { click: () => {
          const days = rule.days.includes(d) ? rule.days.filter((x) => x !== d) : [...rule.days, d];
          if (days.length) apply({ freq: 'weekly', days }); // at least one day stays on
        } },
      }, tr(`wd.${d}`)))));
    }
    if (rule && rule.freq === 'monthly') {
      const day = el('input', { class: 'input', type: 'number', min: '1', max: '31', dataset: { role: 'month-day' }, props: { value: String(rule.monthDay) } });
      day.style.setProperty('width', '72px');
      day.addEventListener('change', () => {
        const v = Math.round(Number(day.value));
        if (v >= 1 && v <= 31) apply({ freq: 'monthly', monthDay: v });
      });
      parts.push(el('div', { class: 'row' }, day, el('span', { class: 'muted' }, tr('detail.monthDay'))));
    }
    if (rule) {
      const next = D.nextOccurrence(rule, D.addDays(rule.lastRun || today, 1));
      const col = D.columnOf(board, card.columnId);
      if (next) parts.push(el('div', { class: 'muted', dataset: { role: 'repeat-next' } }, tr(col && col.done ? 'detail.repeatNext' : 'detail.repeatDone', { date: I.dayLabel(next) })));
    }
    return section(tr('detail.repeat'), ...parts);
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function section(label, ...content) {
    return el('div', null, el('div', { class: 'field-label' }, label), ...content);
  }

  function timerSection(card) {
    const state = ctx.getState();
    const t = state.timer;
    const mine = t && t.cardId === card.id;
    const box = el('div', { class: 'timer-box' });
    if (mine) {
      const phaseText = t.kind === 'stopwatch' ? tr('detail.stopwatchRunning')
        : t.phase === 'work' ? tr('detail.pomodoroNth', { n: t.completed + 1 })
          : t.phase === 'ready' ? tr('detail.breakOver')
            : t.phase === 'long' ? tr('detail.longBreak') : tr('detail.shortBreak');
      box.append(
        el('div', { class: 'timer-big', id: 'detail-clock' }, t.phase === 'ready' ? '--:--' : D.formatClock(D.timerDisplayMs(t, Date.now()))),
        el('div', { class: 'timer-phase' }, phaseText),
        el('div', { class: 'row' },
          t.phase === 'ready' ? el('button', { class: 'btn btn-primary', type: 'button', on: { click: () => { ctx.timer.next(); render(); } } }, tr('detail.nextPomodoro')) : null,
          el('button', { class: 'btn', type: 'button', on: { click: () => { ctx.timer.stop(); render(); } } }, tr('detail.stop'))),
      );
    } else {
      box.append(el('div', { class: 'row' },
        el('button', { class: 'btn btn-primary', type: 'button', on: { click: () => { ctx.timer.start(card.id, 'pomodoro'); render(); } } }, tr('detail.startPomodoro', { n: state.settings.pomodoro.work })),
        el('button', { class: 'btn', type: 'button', on: { click: () => { ctx.timer.start(card.id, 'stopwatch'); render(); } } }, tr('detail.startStopwatch'))));
      if (t) box.append(el('div', { class: 'muted' }, tr('detail.otherRunning')));
    }
    const total = D.trackedMs(card, t, Date.now());
    box.append(el('div', { class: 'muted', id: 'detail-total' }, tr('detail.total', { time: dur(total) })));
    return box;
  }

  function logSection(card) {
    const list = el('div', { class: 'log-list' });
    [...card.timeLog].map((entry, i) => ({ entry, i })).reverse().forEach(({ entry, i }) => {
      list.append(el('div', { class: 'log-item' },
        el('span', null, `${fmtTime(entry.start)} · ${dur(entry.end - entry.start)} · ${tr(`detail.kind.${entry.kind}`)}`),
        el('button', { class: 'mini-btn', type: 'button', title: tr('detail.logDelete'), on: { click: () => {
          const next = card.timeLog.filter((_, j) => j !== i);
          update({ timeLog: next }, true);
        } } }, '×')));
    });
    if (!card.timeLog.length) list.append(el('div', { class: 'muted' }, tr('detail.logEmpty')));
    const minutes = el('input', { class: 'input', type: 'number', min: '1', max: '1440', placeholder: tr('detail.minutes'), props: { value: '' } });
    minutes.style.setProperty('width', '90px');
    const add = () => {
      const m = Math.round(Number(minutes.value));
      if (!(m >= 1 && m <= 1440)) return;
      const end = Date.now();
      update({ timeLog: [...card.timeLog, { start: end - m * 60000, end, kind: 'manual' }] }, true);
    };
    minutes.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    return section(tr('detail.log'), list, el('div', { class: 'row' }, minutes, el('button', { class: 'btn', type: 'button', on: { click: add } }, tr('detail.addTime'))));
  }

  function subtaskSection(card) {
    const done = card.subtasks.filter((s) => s.done).length;
    const bar = el('div', { class: 'progress' }, el('span'));
    bar.firstChild.style.setProperty('--pct', card.subtasks.length ? `${(done / card.subtasks.length) * 100}%` : '0%');
    const list = el('div');
    card.subtasks.forEach((sub, i) => {
      const text = el('input', { class: 'subtask-text', props: { value: sub.text } });
      const save = () => {
        const v = text.value.trim();
        if (v && v !== sub.text) update({ subtasks: card.subtasks.map((s, j) => (j === i ? { ...s, text: v.slice(0, 200) } : s)) });
      };
      text.addEventListener('change', save);
      text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) text.blur(); });
      list.append(el('div', { class: `subtask${sub.done ? ' done' : ''}` },
        el('input', { type: 'checkbox', props: { checked: sub.done }, on: { change: (e) => update({ subtasks: card.subtasks.map((s, j) => (j === i ? { ...s, done: e.target.checked } : s)) }, true) } }),
        text,
        el('button', { class: 'mini-btn', type: 'button', title: tr('detail.deleteSubtask'), on: { click: () => update({ subtasks: card.subtasks.filter((_, j) => j !== i) }, true) } }, '×')));
    });
    const addInput = el('input', { class: 'input', placeholder: tr('detail.addSubtask') });
    addInput.style.setProperty('width', '100%');
    addInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
      const v = addInput.value.trim();
      if (!v) return;
      update({ subtasks: [...card.subtasks, { id: D.uid('sub'), text: v.slice(0, 200), done: false }] }, true);
      requestAnimationFrame(() => {
        const again = drawer().querySelector('[data-role="add-subtask"]');
        if (again) again.focus();
      });
    });
    addInput.dataset.role = 'add-subtask';
    return section(card.subtasks.length ? tr('detail.subtasksProgress', { done, total: card.subtasks.length }) : tr('detail.subtasks'), card.subtasks.length ? bar : null, list, addInput);
  }

  function render() {
    const hit = current();
    if (!hit) {
      close();
      return;
    }
    const { board, card } = hit;
    const col = D.columnOf(board, card.columnId);
    const lane = board.swimlanes.find((l) => l.id === card.swimlaneId);

    const title = el('textarea', { class: 'drawer-title', rows: '1', props: { value: card.title } });
    const fit = () => {
      title.style.setProperty('height', 'auto');
      title.style.setProperty('height', `${title.scrollHeight}px`);
    };
    title.addEventListener('input', () => {
      fit();
      if (title.value.trim()) update({ title: title.value.replace(/\n/g, ' ') }, false, 'title');
    });
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); title.blur(); } });

    const swatches = el('div', { class: 'swatches' }, D.COLORS.map((c) => el('button', {
      class: `swatch${card.color === c ? ' selected' : ''}`, type: 'button', title: tr(`color.${c}`),
      dataset: { color: c }, on: { click: () => update({ color: c }, true) },
    })));

    const due = el('input', { class: 'input', type: 'date', props: { value: card.dueDate || '' } });
    due.addEventListener('pointerdown', beginDatePicker);
    due.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') beginDatePicker(); });
    due.addEventListener('change', () => { endDatePicker(); update({ dueDate: due.value || null }); });
    due.addEventListener('blur', endDatePicker);

    const desc = el('textarea', { class: 'textarea', placeholder: tr('detail.descriptionPlaceholder'), props: { value: card.description } });
    desc.addEventListener('input', () => update({ description: desc.value }, false, 'description'));

    const node = drawer();
    node.replaceChildren(
      el('div', { class: 'drawer-head' }, title, el('button', { class: 'btn btn-icon', type: 'button', title: tr('detail.close'), on: { click: close } }, '×')),
      el('div', { class: 'drawer-where' }, `${board.name} / ${col ? col.name : ''}${board.swimlanes.length > 1 && lane ? ` / ${lane.name}` : ''}`),
      el('div', { class: 'drawer-body' },
        section(tr('detail.color'), swatches),
        section(tr('detail.due'), el('div', { class: 'row' }, due, card.dueDate ? el('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => update({ dueDate: null }, true) } }, tr('detail.clear')) : null)),
        repeatSection(board, card),
        section(tr('detail.description'), desc),
        subtaskSection(card),
        section(tr('detail.timer'), timerSection(card)),
        logSection(card)),
      el('div', { class: 'drawer-foot' },
        el('span', null, tr('detail.created', { time: fmtTime(card.createdAt) }) + (card.completedAt ? tr('detail.completed', { time: fmtTime(card.completedAt) }) : '')),
        el('div', { class: 'row' },
          el('button', { class: 'btn btn-ghost', type: 'button', dataset: { role: 'archive-card' }, on: { click: () => {
            flushEdits();
            D.archiveCard(ctx.getState(), board, card.id, Date.now());
            const entry = ctx.commit({ undo: tr('undo.archiveCard') });
            close();
            ctx.timer.sync();
            UI.toast(tr('archive.archived', { title: card.title }), 6000, undoAction(entry));
          } } }, tr('detail.archive')),
          // No "are you sure": the toast offers 撤销, and Ctrl+Z works too.
          el('button', { class: 'btn btn-danger', type: 'button', dataset: { role: 'delete-card' }, on: { click: () => {
            flushEdits();
            D.deleteCard(ctx.getState(), board, card.id);
            const entry = ctx.commit({ undo: tr('undo.deleteCard') });
            close();
            ctx.timer.sync();
            UI.toast(tr('deleted.card', { title: card.title }), 6000, undoAction(entry));
          } } }, tr('detail.deleteCard')))),
    );
    node.hidden = false;
    requestAnimationFrame(fit);
  }

  /** Called every second while a timer runs: only the clock texts change. */
  function tick() {
    const hit = current();
    if (!hit) return;
    const t = ctx.getState().timer;
    const clock = document.getElementById('detail-clock');
    if (clock && t && t.cardId === hit.card.id && t.phase !== 'ready') clock.textContent = D.formatClock(D.timerDisplayMs(t, Date.now()));
    const total = document.getElementById('detail-total');
    if (total) total.textContent = tr('detail.total', { time: dur(D.trackedMs(hit.card, t, Date.now())) });
  }

  window.KanbanDetail = { init, open, close, render, tick, isOpen: () => !!cardId, openId: () => cardId };
})();
