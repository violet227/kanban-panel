// Board data model and every rule that changes it. No DOM, no IPC: the renderer and the node
// tests share this file (UMD), so anything that decides where a card goes or how long it took
// lives here with a test beside it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KanbanDomain = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const VERSION = 1;
  const COLORS = ['none', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'gray'];
  // Names for a new board. The UI passes them in its current language (i18n.js boardDefaults);
  // these Chinese ones are the fallback. The last column is the done column.
  const DEFAULT_NAMES = { board: '我的看板', lane: '默认', columns: ['待办', '今天要做', '进行中', '完成'] };
  const LANGS = ['zh', 'en'];
  const DEFAULT_LANG = 'zh';
  const DEFAULT_POMODORO = { work: 25, short: 5, long: 15, longEvery: 4 };
  const THEMES = ['system', 'dark', 'light']; // 'system' follows the Windows app mode
  const DEFAULT_THEME = 'light';
  const MIN_LOG_MS = 1000; // shorter timer segments are noise, not work
  const DEFAULT_ARCHIVE_DAYS = 7; // done cards move to the archive this long after completion (0 = never)
  const DAY_MS = 86400000;
  const REPEAT_FREQS = ['daily', 'weekdays', 'weekly', 'monthly'];
  const IMPORT_MAX_ITEMS = 200;
  const IMPORT_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

  function uid(prefix) {
    const c = globalThis.crypto;
    const rand = c && typeof c.randomUUID === 'function'
      ? c.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
    return `${prefix}-${rand}`;
  }

  const norm = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase();

  // ---------- dates ----------

  /** Local calendar date of a timestamp as YYYY-MM-DD. */
  function localDate(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /** Accepts YYYY-MM-DD, an ISO string or a millisecond timestamp; returns YYYY-MM-DD or null. */
  function parseDueDate(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
      const s = value.trim();
      const [y, m, d] = s.split('-').map(Number);
      const check = new Date(y, m - 1, d);
      return check.getFullYear() === y && check.getMonth() === m - 1 && check.getDate() === d ? s : null;
    }
    const ts = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(ts) ? localDate(ts) : null;
  }

  /** 'overdue' | 'today' | 'soon' (within 2 days) | null; cards in a done column never warn. */
  function dueStatus(card, now, columnDone) {
    if (!card.dueDate || columnDone) return null;
    const today = localDate(now);
    if (card.dueDate < today) return 'overdue';
    if (card.dueDate === today) return 'today';
    if (card.dueDate <= localDate(now + 2 * 86400000)) return 'soon';
    return null;
  }

  // ---------- construction and loading ----------

  function createBoard(name, names = DEFAULT_NAMES) {
    const colNames = Array.isArray(names.columns) && names.columns.length ? names.columns : DEFAULT_NAMES.columns;
    const columns = colNames.map((n, i) => ({ id: uid('col'), name: n, wipLimit: 0, done: i === colNames.length - 1 }));
    return {
      id: uid('board'),
      name: name || names.board || DEFAULT_NAMES.board,
      columns,
      swimlanes: [{ id: uid('lane'), name: names.lane || DEFAULT_NAMES.lane, collapsed: false }],
      cards: [],
      archive: [],   // archived cards: off the board, searchable and restorable
      recurring: [], // repeat rules that add a new card when their day comes
    };
  }

  function createDefaultState(names = DEFAULT_NAMES, language = DEFAULT_LANG) {
    const board = createBoard(names.board, names);
    return {
      version: VERSION,
      activeBoardId: board.id,
      boards: [board],
      settings: { pomodoro: { ...DEFAULT_POMODORO }, pinned: false, theme: DEFAULT_THEME, language: LANGS.includes(language) ? language : DEFAULT_LANG, fun: true, archiveDays: DEFAULT_ARCHIVE_DAYS },
      timer: null,
    };
  }

  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const str = (v, max, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);

  function normalizeCard(raw, board) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
    const columnId = board.columns.some((c) => c.id === raw.columnId) ? raw.columnId : board.columns[0].id;
    const swimlaneId = board.swimlanes.some((l) => l.id === raw.swimlaneId) ? raw.swimlaneId : board.swimlanes[0].id;
    return {
      id: raw.id,
      title: str(raw.title, 200, '未命名'),
      description: str(raw.description, 20000),
      color: COLORS.includes(raw.color) ? raw.color : 'none',
      columnId,
      swimlaneId,
      order: Number.isFinite(raw.order) ? raw.order : 0,
      dueDate: parseDueDate(raw.dueDate),
      subtasks: Array.isArray(raw.subtasks)
        ? raw.subtasks.filter(isObj).map((s) => ({ id: str(s.id, 64) || uid('sub'), text: str(s.text, 200), done: !!s.done }))
        : [],
      timeLog: Array.isArray(raw.timeLog)
        ? raw.timeLog.filter((t) => isObj(t) && Number.isFinite(t.start) && Number.isFinite(t.end) && t.end > t.start)
          .map((t) => ({ start: t.start, end: t.end, kind: ['pomodoro', 'stopwatch', 'manual'].includes(t.kind) ? t.kind : 'manual' }))
        : [],
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
      completedAt: Number.isFinite(raw.completedAt) ? raw.completedAt : null,
      recurringId: typeof raw.recurringId === 'string' && raw.recurringId ? raw.recurringId.slice(0, 64) : null,
      restoredAt: Number.isFinite(raw.restoredAt) ? raw.restoredAt : null, // back from the archive: its archive clock restarts
    };
  }

  /** An archived card keeps where it was; a column deleted since falls back to the done column. */
  function normalizeArchived(raw, board) {
    if (!isObj(raw)) return null;
    const home = board.columns.some((c) => c.id === raw.columnId) ? raw.columnId : (board.columns.find((c) => c.done) || board.columns[0]).id;
    const card = normalizeCard({ ...raw, columnId: home }, board);
    if (card) card.archivedAt = Number.isFinite(raw.archivedAt) ? raw.archivedAt : 0;
    return card;
  }

  function normalizeRule(raw) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !REPEAT_FREQS.includes(raw.freq)) return null;
    const tpl = isObj(raw.template) ? raw.template : {};
    return {
      id: raw.id.slice(0, 64),
      ...repeatSpec(raw),
      columnId: str(raw.columnId, 64),
      swimlaneId: str(raw.swimlaneId, 64),
      template: {
        title: str(tpl.title, 200, '未命名') || '未命名',
        description: str(tpl.description, 20000),
        color: COLORS.includes(tpl.color) ? tpl.color : 'none',
        subtasks: Array.isArray(tpl.subtasks) ? tpl.subtasks.filter((x) => typeof x === 'string').map((x) => x.slice(0, 200)).slice(0, 50) : [],
      },
      lastRun: parseDueDate(raw.lastRun), // the last day it made (or covered) a card
      lastCardId: typeof raw.lastCardId === 'string' ? raw.lastCardId : null,
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    };
  }

  function normalizeBoard(raw) {
    if (!isObj(raw) || typeof raw.id !== 'string') return null;
    const columns = Array.isArray(raw.columns)
      ? raw.columns.filter((c) => isObj(c) && typeof c.id === 'string')
        .map((c) => ({ id: c.id, name: str(c.name, 60, '列'), wipLimit: Math.max(0, Math.floor(Number(c.wipLimit) || 0)), done: !!c.done }))
      : [];
    const swimlanes = Array.isArray(raw.swimlanes)
      ? raw.swimlanes.filter((l) => isObj(l) && typeof l.id === 'string')
        .map((l) => ({ id: l.id, name: str(l.name, 60, '泳道'), collapsed: !!l.collapsed }))
      : [];
    const fresh = createBoard();
    const board = {
      id: raw.id,
      name: str(raw.name, 60, '看板'),
      columns: columns.length ? columns : fresh.columns,
      swimlanes: swimlanes.length ? swimlanes : fresh.swimlanes,
      cards: [],
      archive: [],
      recurring: [],
    };
    const seen = new Set();
    for (const c of Array.isArray(raw.cards) ? raw.cards : []) {
      const card = normalizeCard(c, board);
      if (card && !seen.has(card.id)) {
        seen.add(card.id);
        board.cards.push(card);
      }
    }
    for (const c of Array.isArray(raw.archive) ? raw.archive : []) {
      const card = normalizeArchived(c, board);
      if (card && !seen.has(card.id)) {
        seen.add(card.id);
        board.archive.push(card);
      }
    }
    const rules = new Set();
    for (const r of Array.isArray(raw.recurring) ? raw.recurring : []) {
      const rule = normalizeRule(r);
      if (rule && !rules.has(rule.id)) {
        rules.add(rule.id);
        board.recurring.push(rule);
      }
    }
    return board;
  }

  /** Repairs whatever was read from disk into a valid state; never throws. */
  function normalizeState(raw) {
    if (!isObj(raw)) return createDefaultState();
    const boards = (Array.isArray(raw.boards) ? raw.boards : []).map(normalizeBoard).filter(Boolean);
    if (!boards.length) return createDefaultState();
    const p = isObj(raw.settings) && isObj(raw.settings.pomodoro) ? raw.settings.pomodoro : {};
    const minutes = (v, d, lo, hi) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n >= lo && n <= hi ? n : d;
    };
    const state = {
      version: VERSION,
      activeBoardId: boards.some((b) => b.id === raw.activeBoardId) ? raw.activeBoardId : boards[0].id,
      boards,
      settings: {
        pomodoro: {
          work: minutes(p.work, DEFAULT_POMODORO.work, 1, 180),
          short: minutes(p.short, DEFAULT_POMODORO.short, 1, 60),
          long: minutes(p.long, DEFAULT_POMODORO.long, 1, 120),
          longEvery: minutes(p.longEvery, DEFAULT_POMODORO.longEvery, 1, 12),
        },
        pinned: !!(isObj(raw.settings) && raw.settings.pinned),
        theme: isObj(raw.settings) && THEMES.includes(raw.settings.theme) ? raw.settings.theme : DEFAULT_THEME,
        language: isObj(raw.settings) && LANGS.includes(raw.settings.language) ? raw.settings.language : DEFAULT_LANG,
        fun: !(isObj(raw.settings) && raw.settings.fun === false), // playful effects, on unless turned off
        archiveDays: minutes(isObj(raw.settings) ? raw.settings.archiveDays : undefined, DEFAULT_ARCHIVE_DAYS, 0, 365),
      },
      timer: null,
    };
    if (isObj(raw.timer) && findCard(state, raw.timer.cardId)) state.timer = { ...raw.timer };
    return state;
  }

  // ---------- lookup ----------

  const activeBoard = (state) => state.boards.find((b) => b.id === state.activeBoardId) || state.boards[0];

  function findCard(state, cardId) {
    for (const board of state.boards) {
      const card = board.cards.find((c) => c.id === cardId);
      if (card) return { board, card };
    }
    return null;
  }

  const columnOf = (board, id) => board.columns.find((c) => c.id === id);

  function cellCards(board, columnId, swimlaneId) {
    return board.cards
      .filter((c) => c.columnId === columnId && c.swimlaneId === swimlaneId)
      .sort((a, b) => a.order - b.order);
  }

  const columnCount = (board, columnId) => board.cards.filter((c) => c.columnId === columnId).length;

  function renumber(board, columnId, swimlaneId) {
    cellCards(board, columnId, swimlaneId).forEach((c, i) => { c.order = i; });
  }

  function syncCompletion(board, card, now) {
    const done = !!(columnOf(board, card.columnId) || {}).done;
    if (done && !card.completedAt) card.completedAt = now;
    if (!done) card.completedAt = null;
  }

  // ---------- cards ----------

  function addCard(board, fields, now) {
    const columnId = columnOf(board, fields.columnId) ? fields.columnId : board.columns[0].id;
    const swimlaneId = board.swimlanes.some((l) => l.id === fields.swimlaneId) ? fields.swimlaneId : board.swimlanes[0].id;
    const card = {
      id: fields.id || uid('card'),
      title: String(fields.title || '').trim().slice(0, 200) || '未命名',
      description: String(fields.description || '').slice(0, 20000),
      color: COLORS.includes(fields.color) ? fields.color : 'none',
      columnId,
      swimlaneId,
      order: cellCards(board, columnId, swimlaneId).length,
      dueDate: parseDueDate(fields.dueDate),
      subtasks: (fields.subtasks || []).map((text) => ({ id: uid('sub'), text: String(text).slice(0, 200), done: false })),
      timeLog: [],
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      recurringId: null,
      restoredAt: null,
    };
    board.cards.push(card);
    syncCompletion(board, card, now);
    return card;
  }

  const EDITABLE = ['title', 'description', 'color', 'dueDate', 'subtasks', 'timeLog'];

  function updateCard(board, cardId, patch, now) {
    const card = board.cards.find((c) => c.id === cardId);
    if (!card) return null;
    for (const key of EDITABLE) {
      if (!(key in patch)) continue;
      if (key === 'title') card.title = String(patch.title).trim().slice(0, 200) || card.title;
      else if (key === 'color') card.color = COLORS.includes(patch.color) ? patch.color : card.color;
      else if (key === 'dueDate') card.dueDate = parseDueDate(patch.dueDate);
      else card[key] = patch[key];
    }
    card.updatedAt = now;
    return card;
  }

  function deleteCard(state, board, cardId) {
    const card = board.cards.find((c) => c.id === cardId);
    if (!card) return false;
    if (state.timer && state.timer.cardId === cardId) state.timer = null;
    board.cards = board.cards.filter((c) => c.id !== cardId);
    renumber(board, card.columnId, card.swimlaneId);
    return true;
  }

  /** Moves a card to index `toIndex` of the target cell; both cells are renumbered 0..n. */
  function moveCard(board, cardId, toColumnId, toSwimlaneId, toIndex, now) {
    const card = board.cards.find((c) => c.id === cardId);
    if (!card || !columnOf(board, toColumnId) || !board.swimlanes.some((l) => l.id === toSwimlaneId)) return false;
    const from = { columnId: card.columnId, swimlaneId: card.swimlaneId };
    const target = cellCards(board, toColumnId, toSwimlaneId).filter((c) => c.id !== cardId);
    const index = Math.max(0, Math.min(target.length, Math.floor(toIndex)));
    target.splice(index, 0, card);
    card.columnId = toColumnId;
    card.swimlaneId = toSwimlaneId;
    target.forEach((c, i) => { c.order = i; });
    if (from.columnId !== toColumnId || from.swimlaneId !== toSwimlaneId) renumber(board, from.columnId, from.swimlaneId);
    syncCompletion(board, card, now);
    card.updatedAt = now;
    return true;
  }

  // ---------- columns, swimlanes, boards ----------

  function moveItem(list, id, toIndex) {
    const from = list.findIndex((x) => x.id === id);
    if (from < 0) return false;
    const [item] = list.splice(from, 1);
    list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, item);
    return true;
  }

  function addColumn(board, name) {
    const col = { id: uid('col'), name: String(name || '新列').trim().slice(0, 60) || '新列', wipLimit: 0, done: false };
    const doneIndex = board.columns.findIndex((c) => c.done);
    if (doneIndex >= 0) board.columns.splice(doneIndex, 0, col); // new work columns go before "done"
    else board.columns.push(col);
    return col;
  }

  function updateColumn(board, columnId, patch, now) {
    const col = columnOf(board, columnId);
    if (!col) return null;
    if ('name' in patch) col.name = String(patch.name).trim().slice(0, 60) || col.name;
    if ('wipLimit' in patch) col.wipLimit = Math.max(0, Math.floor(Number(patch.wipLimit) || 0));
    if ('done' in patch) {
      col.done = !!patch.done;
      board.cards.filter((c) => c.columnId === columnId).forEach((c) => syncCompletion(board, c, now));
    }
    return col;
  }

  /** Refuses to delete a column that still holds cards, or the last column. */
  function deleteColumn(board, columnId) {
    if (board.columns.length <= 1 || columnCount(board, columnId) > 0) return false;
    board.columns = board.columns.filter((c) => c.id !== columnId);
    return true;
  }

  const wipExceeded = (board, col) => col.wipLimit > 0 && columnCount(board, col.id) > col.wipLimit;

  function addSwimlane(board, name) {
    const lane = { id: uid('lane'), name: String(name || '新泳道').trim().slice(0, 60) || '新泳道', collapsed: false };
    board.swimlanes.push(lane);
    return lane;
  }

  function updateSwimlane(board, laneId, patch) {
    const lane = board.swimlanes.find((l) => l.id === laneId);
    if (!lane) return null;
    if ('name' in patch) lane.name = String(patch.name).trim().slice(0, 60) || lane.name;
    if ('collapsed' in patch) lane.collapsed = !!patch.collapsed;
    return lane;
  }

  /** Cards of a deleted lane move to the end of the first remaining lane, column by column. */
  function deleteSwimlane(board, laneId, now) {
    if (board.swimlanes.length <= 1 || !board.swimlanes.some((l) => l.id === laneId)) return false;
    board.swimlanes = board.swimlanes.filter((l) => l.id !== laneId);
    const target = board.swimlanes[0].id;
    for (const col of board.columns) {
      const moving = board.cards.filter((c) => c.columnId === col.id && c.swimlaneId === laneId).sort((a, b) => a.order - b.order);
      let next = cellCards(board, col.id, target).length;
      for (const card of moving) {
        card.swimlaneId = target;
        card.order = next++;
        card.updatedAt = now;
      }
    }
    return true;
  }

  function addBoard(state, name, names) {
    const board = createBoard(String(name || '新看板').trim().slice(0, 60) || '新看板', names);
    state.boards.push(board);
    state.activeBoardId = board.id;
    return board;
  }

  function deleteBoard(state, boardId) {
    if (state.boards.length <= 1) return false;
    const board = state.boards.find((b) => b.id === boardId);
    if (!board) return false;
    if (state.timer && board.cards.some((c) => c.id === state.timer.cardId)) state.timer = null;
    state.boards = state.boards.filter((b) => b.id !== boardId);
    if (state.activeBoardId === boardId) state.activeBoardId = state.boards[0].id;
    return true;
  }

  /** Cells renumbered 0..n everywhere (after an undo puts orders back from different times). */
  function renumberAll(board) {
    for (const col of board.columns) for (const lane of board.swimlanes) renumber(board, col.id, lane.id);
  }

  // ---------- archive ----------

  const doneColumn = (board) => board.columns.find((c) => c.done) || null;

  /** Takes a card off the board into its archive (a timer running on it is stopped and logged). */
  function archiveCard(state, board, cardId, now) {
    const card = board.cards.find((c) => c.id === cardId);
    if (!card) return null;
    if (state.timer && state.timer.cardId === cardId) stopTimer(state, now);
    board.cards = board.cards.filter((c) => c.id !== cardId);
    renumber(board, card.columnId, card.swimlaneId);
    card.archivedAt = now;
    board.archive.unshift(card); // newest first
    return card;
  }

  /** Every card of a column into the archive; returns how many. */
  function archiveColumn(state, board, columnId, now) {
    const ids = board.cards.filter((c) => c.columnId === columnId).map((c) => c.id);
    for (const id of ids) archiveCard(state, board, id, now);
    return ids.length;
  }

  /**
   * Back where it was (at the top of its cell); a column or lane deleted since falls back to the
   * done column / first lane. Its archive clock restarts, so auto archive does not take it again.
   */
  function restoreCard(board, cardId, now) {
    const card = board.archive.find((c) => c.id === cardId);
    if (!card) return null;
    board.archive = board.archive.filter((c) => c.id !== cardId);
    delete card.archivedAt;
    if (!columnOf(board, card.columnId)) card.columnId = (doneColumn(board) || board.columns[0]).id;
    if (!board.swimlanes.some((l) => l.id === card.swimlaneId)) card.swimlaneId = board.swimlanes[0].id;
    card.order = -1;
    card.restoredAt = now;
    card.updatedAt = now;
    board.cards.push(card);
    renumber(board, card.columnId, card.swimlaneId);
    syncCompletion(board, card, now);
    return card;
  }

  function deleteArchived(board, cardId) {
    const before = board.archive.length;
    board.archive = board.archive.filter((c) => c.id !== cardId);
    return board.archive.length < before;
  }

  /** Done cards finished (or restored) at least settings.archiveDays ago go to the archive. */
  function autoArchive(state, now) {
    const days = state.settings.archiveDays;
    const moved = [];
    if (!(days > 0)) return moved;
    for (const board of state.boards) {
      const due = board.cards.filter((c) => {
        const col = columnOf(board, c.columnId);
        if (!col || !col.done || !c.completedAt) return false;
        if (state.timer && state.timer.cardId === c.id) return false;
        return now - Math.max(c.completedAt, c.restoredAt || 0) >= days * DAY_MS;
      });
      for (const card of due) moved.push({ board, card: archiveCard(state, board, card.id, now) });
    }
    return moved;
  }

  /** Archived cards of a board matching a search, newest first. */
  function searchArchive(board, query) {
    const filter = { query, color: '', due: '' };
    return board.archive.filter((c) => matchesFilter(c, filter, 0, true)).sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));
  }

  // ---------- repeating cards ----------
  // A rule belongs to a board: { freq: daily | weekdays | weekly (days: 1 = Mon … 7 = Sun) |
  // monthly (monthDay, the month's last day when it is shorter), template, columnId, swimlaneId,
  // lastRun (the last day it made or covered a card), lastCardId }. On a day the rule occurs it adds
  // a copy of its last card (subtasks unticked, due that day) — unless that card is still not done.
  // A day the app was not running is made up once, for the latest missed day only.

  function addDays(date, n) {
    const [y, m, d] = date.split('-').map(Number);
    return localDate(new Date(y, m - 1, d + n).getTime());
  }

  /** 1 = Monday … 7 = Sunday. */
  function isoWeekday(date) {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(y, m - 1, d).getDay() || 7;
  }

  function repeatSpec(raw) {
    const freq = REPEAT_FREQS.includes(raw && raw.freq) ? raw.freq : 'daily';
    const days = [...new Set((Array.isArray(raw && raw.days) ? raw.days : []).map((x) => Math.floor(Number(x))).filter((x) => x >= 1 && x <= 7))].sort((a, b) => a - b);
    const day = Math.floor(Number(raw && raw.monthDay));
    return { freq, days: freq === 'weekly' ? (days.length ? days : [1]) : [], monthDay: freq === 'monthly' ? (day >= 1 && day <= 31 ? day : 1) : 0 };
  }

  function occursOn(rule, date) {
    if (rule.freq === 'daily') return true;
    const wd = isoWeekday(date);
    if (rule.freq === 'weekdays') return wd <= 5;
    if (rule.freq === 'weekly') return rule.days.includes(wd);
    if (rule.freq === 'monthly') {
      const [y, m, d] = date.split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      return d === Math.min(rule.monthDay, last);
    }
    return false;
  }

  /** First day on or after `from` (YYYY-MM-DD) the rule occurs. */
  function nextOccurrence(rule, from) {
    for (let i = 0; i < 400; i++) {
      const day = addDays(from, i);
      if (occursOn(rule, day)) return day;
    }
    return null;
  }

  /** Latest day in (after, until] the rule occurs, or null. */
  function latestOccurrence(rule, after, until) {
    for (let i = 0; i < 400; i++) {
      const day = addDays(until, -i);
      if (after && day <= after) return null;
      if (occursOn(rule, day)) return day;
    }
    return null;
  }

  const templateOf = (card) => ({ title: card.title, description: card.description, color: card.color, subtasks: card.subtasks.map((x) => x.text) });
  const ruleOf = (board, card) => (card && card.recurringId && (board.recurring || []).find((r) => r.id === card.recurringId)) || null;

  /**
   * Makes a card repeat (spec { freq, days?, monthDay? }), changes its schedule, or stops it
   * (spec null; the cards stay). The card becomes the rule's current card and covers the next day
   * the rule occurs; it gets that day as its due date if it has none yet.
   */
  function setRepeat(board, cardId, spec, now) {
    const card = board.cards.find((c) => c.id === cardId);
    if (!card) return null;
    let rule = ruleOf(board, card);
    if (!spec) {
      if (rule) {
        board.recurring = board.recurring.filter((r) => r.id !== rule.id);
        for (const c of [...board.cards, ...board.archive]) if (c.recurringId === rule.id) c.recurringId = null;
      }
      card.recurringId = null;
      return null;
    }
    const col = columnOf(board, card.columnId);
    const work = col && !col.done ? col : board.columns.find((c) => !c.done) || board.columns[0];
    if (!rule) {
      rule = { id: uid('rule'), createdAt: now };
      board.recurring.push(rule);
    }
    Object.assign(rule, repeatSpec(spec), {
      columnId: work.id,
      swimlaneId: card.swimlaneId,
      template: templateOf(card),
      lastCardId: card.id,
    });
    const today = localDate(now);
    if (col && col.done) {
      rule.lastRun = today; // already done: the next card comes on the next day it occurs
    } else {
      rule.lastRun = nextOccurrence(rule, today); // still open: it is the card for the next day
      if (!card.dueDate) card.dueDate = rule.lastRun;
    }
    card.recurringId = rule.id;
    card.updatedAt = now;
    return rule;
  }

  function deleteRule(board, ruleId) {
    const before = board.recurring.length;
    board.recurring = board.recurring.filter((r) => r.id !== ruleId);
    for (const c of [...board.cards, ...board.archive]) if (c.recurringId === ruleId) c.recurringId = null;
    return board.recurring.length < before;
  }

  /** Adds the cards whose day has come; returns [{ board, card, rule }]. */
  function runRecurring(state, now) {
    const today = localDate(now);
    const made = [];
    for (const board of state.boards) {
      for (const rule of board.recurring) {
        if (!rule.lastRun) {
          rule.lastRun = today; // a rule from an older file: start from today
          continue;
        }
        const day = latestOccurrence(rule, rule.lastRun, today);
        if (!day) continue;
        rule.lastRun = day;
        const prev = board.cards.find((c) => c.id === rule.lastCardId);
        const prevCol = prev && columnOf(board, prev.columnId);
        if (prev && !(prevCol && prevCol.done)) continue; // the last one is still open: no pile-up
        const source = prev || board.archive.find((c) => c.id === rule.lastCardId);
        if (source) rule.template = templateOf(source);
        const target = columnOf(board, rule.columnId);
        const columnId = target && !target.done ? target.id : (board.columns.find((c) => !c.done) || board.columns[0]).id;
        const card = addCard(board, { ...rule.template, columnId, swimlaneId: rule.swimlaneId, dueDate: day }, now);
        card.recurringId = rule.id;
        rule.lastCardId = card.id;
        made.push({ board, card, rule });
      }
    }
    return made;
  }

  // ---------- search ----------

  /** filter: { query, color ('' = any), due ('' | 'overdue' | 'today' | 'week' | 'none') } */
  function matchesFilter(card, filter, now, columnDone) {
    const q = norm(filter.query);
    if (q) {
      const hay = norm([card.title, card.description, ...card.subtasks.map((s) => s.text)].join(' '));
      if (!q.split(' ').every((word) => hay.includes(word))) return false;
    }
    if (filter.color && card.color !== filter.color) return false;
    if (filter.due) {
      const today = localDate(now);
      if (filter.due === 'none') return !card.dueDate;
      if (!card.dueDate || columnDone) return false;
      if (filter.due === 'overdue') return card.dueDate < today;
      if (filter.due === 'today') return card.dueDate <= today;
      if (filter.due === 'week') return card.dueDate <= localDate(now + 7 * 86400000);
    }
    return true;
  }

  // ---------- time tracking ----------

  const segmentMs = (t) => Math.max(0, t.end - t.start);

  /** Logged time plus the running timer's current work segment, if it is on this card. */
  function trackedMs(card, timer, now) {
    let total = card.timeLog.reduce((sum, t) => sum + segmentMs(t), 0);
    if (timer && timer.cardId === card.id && isWorking(timer)) total += Math.max(0, now - timer.phaseStartedAt);
    return total;
  }

  const isWorking = (timer) => !!timer && (timer.kind === 'stopwatch' || timer.phase === 'work');

  function logSegment(state, start, end, kind) {
    const hit = state.timer && findCard(state, state.timer.cardId);
    if (!hit || end - start < MIN_LOG_MS) return null;
    const entry = { start, end, kind };
    hit.card.timeLog.push(entry);
    hit.card.updatedAt = end;
    return entry;
  }

  function phaseMinutes(settings, phase) {
    const p = settings.pomodoro;
    return phase === 'work' ? p.work : phase === 'short' ? p.short : p.long;
  }

  /** Starts a pomodoro or stopwatch on a card; a running timer is stopped (and logged) first. */
  function startTimer(state, cardId, kind, now) {
    if (!findCard(state, cardId)) return null;
    if (state.timer) stopTimer(state, now);
    state.timer = kind === 'stopwatch'
      ? { cardId, kind: 'stopwatch', phase: 'running', phaseStartedAt: now, phaseEndsAt: null, completed: 0 }
      : { cardId, kind: 'pomodoro', phase: 'work', phaseStartedAt: now, phaseEndsAt: now + phaseMinutes(state.settings, 'work') * 60000, completed: 0 };
    return state.timer;
  }

  /** After a break the timer waits in 'ready' until the user starts the next pomodoro. */
  function startNextPomodoro(state, now) {
    const t = state.timer;
    if (!t || t.kind !== 'pomodoro' || t.phase !== 'ready') return null;
    Object.assign(t, { phase: 'work', phaseStartedAt: now, phaseEndsAt: now + phaseMinutes(state.settings, 'work') * 60000 });
    return t;
  }

  /** Stops the timer, logging the work done in the current segment (breaks are never logged). */
  function stopTimer(state, now) {
    const t = state.timer;
    if (!t) return null;
    let entry = null;
    if (isWorking(t)) {
      const end = t.kind === 'pomodoro' ? Math.min(now, t.phaseEndsAt) : now;
      entry = logSegment(state, t.phaseStartedAt, end, t.kind);
    }
    state.timer = null;
    return entry;
  }

  /**
   * Applies phase ends that are due at `now`. Work -> break logs the full work phase; break ->
   * 'ready' waits for the user, so time away from the desk is never counted as work. Returns
   * the transitions that happened (for notifications).
   */
  function advanceTimer(state, now) {
    const t = state.timer;
    const events = [];
    if (!t || t.kind !== 'pomodoro') return events;
    if (t.phase === 'work' && now >= t.phaseEndsAt) {
      logSegment(state, t.phaseStartedAt, t.phaseEndsAt, 'pomodoro');
      t.completed += 1;
      const brk = t.completed % state.settings.pomodoro.longEvery === 0 ? 'long' : 'short';
      const start = t.phaseEndsAt;
      Object.assign(t, { phase: brk, phaseStartedAt: start, phaseEndsAt: start + phaseMinutes(state.settings, brk) * 60000 });
      events.push({ type: 'work-done', breakPhase: brk });
    }
    if ((t.phase === 'short' || t.phase === 'long') && now >= t.phaseEndsAt) {
      Object.assign(t, { phase: 'ready', phaseStartedAt: t.phaseEndsAt, phaseEndsAt: null });
      events.push({ type: 'break-done' });
    }
    return events;
  }

  /** Milliseconds shown on the timer: countdown for pomodoro phases, elapsed for a stopwatch. */
  function timerDisplayMs(timer, now) {
    if (!timer) return 0;
    if (timer.kind === 'stopwatch') return Math.max(0, now - timer.phaseStartedAt);
    if (timer.phase === 'ready') return 0;
    return Math.max(0, timer.phaseEndsAt - now);
  }

  function formatClock(ms) {
    const total = Math.round(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }

  const DURATION_UNITS = {
    zh: { zero: '0分', s: (n) => `${n}秒`, m: (n) => `${n}分`, h: (n) => `${n}时`, hm: (h, m) => `${h}时${m}分` },
    en: { zero: '0m', s: (n) => `${n}s`, m: (n) => `${n}m`, h: (n) => `${n}h`, hm: (h, m) => `${h}h ${m}m` },
  };

  function formatDuration(ms, lang = DEFAULT_LANG) {
    const u = DURATION_UNITS[lang] || DURATION_UNITS[DEFAULT_LANG];
    if (ms < 60000) return ms <= 0 ? u.zero : u.s(Math.max(1, Math.round(ms / 1000)));
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return u.m(minutes);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? u.hm(h, m) : u.h(h);
  }

  // ---------- inbox import ----------

  function findByName(list, value) {
    if (value == null || value === '') return null;
    return list.find((x) => x.id === value) || list.find((x) => norm(x.name) === norm(value)) || null;
  }

  /**
   * Appends cards described by an inbox file. Never modifies or removes existing cards.
   * payload: { cards: [...] } or an array; each { title, board?, column?, swimlane?,
   * description?, color?, due?, subtasks?, id? }. Returns a report for the .report.json file.
   */
  function mergeInboxImport(state, payload, options) {
    const { fileHash = '', now = Date.now() } = options || {};
    const items = Array.isArray(payload) ? payload : isObj(payload) && Array.isArray(payload.cards) ? payload.cards : null;
    if (!items) return { status: 'rejected', reason: '顶层必须是数组，或带 cards 数组的对象', imported: [], skipped: [], warnings: [] };
    const report = { status: 'none', imported: [], skipped: [], warnings: [] };
    const existing = new Set(state.boards.flatMap((b) => [...b.cards, ...(b.archive || [])].map((c) => c.id)));
    items.forEach((item, index) => {
      if (index >= IMPORT_MAX_ITEMS) {
        report.skipped.push({ index, reason: `单个文件最多 ${IMPORT_MAX_ITEMS} 条` });
        return;
      }
      if (!isObj(item)) return report.skipped.push({ index, reason: '条目必须是对象' });
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      if (!title) return report.skipped.push({ index, reason: '缺少 title' });
      if (title.length > 200) return report.skipped.push({ index, reason: 'title 超过 200 个字符' });
      let id = item.id;
      if (id != null && (typeof id !== 'string' || !IMPORT_ID_RE.test(id))) {
        return report.skipped.push({ index, reason: 'id 只能包含字母、数字和 . _ : -，最长 128' });
      }
      id = id || `inbox-${String(fileHash).slice(0, 12) || 'nohash'}-${index}`;
      if (existing.has(id)) return report.skipped.push({ index, reason: `id ${id} 已存在` });

      const board = findByName(state.boards, item.board) || activeBoard(state);
      if (item.board && !findByName(state.boards, item.board)) report.warnings.push({ index, message: `找不到看板「${item.board}」，已放到「${board.name}」` });
      const column = findByName(board.columns, item.column) || board.columns[0];
      if (item.column && !findByName(board.columns, item.column)) report.warnings.push({ index, message: `找不到列「${item.column}」，已放到「${column.name}」` });
      const lane = findByName(board.swimlanes, item.swimlane) || board.swimlanes[0];
      if (item.swimlane && !findByName(board.swimlanes, item.swimlane)) report.warnings.push({ index, message: `找不到泳道「${item.swimlane}」，已放到「${lane.name}」` });
      let color = 'none';
      if (item.color != null) {
        if (COLORS.includes(item.color)) color = item.color;
        else report.warnings.push({ index, message: `颜色 ${item.color} 无效，可用：${COLORS.join(' ')}` });
      }
      const dueDate = parseDueDate(item.due);
      if (item.due != null && item.due !== '' && !dueDate) report.warnings.push({ index, message: `无法识别截止日期 ${item.due}` });
      const subtasks = Array.isArray(item.subtasks) ? item.subtasks.filter((s) => typeof s === 'string' && s.trim()).slice(0, 50) : [];

      const card = addCard(board, {
        id,
        title,
        description: typeof item.description === 'string' ? item.description : '',
        color,
        columnId: column.id,
        swimlaneId: lane.id,
        dueDate,
        subtasks,
      }, now);
      existing.add(id);
      report.imported.push({ index, id: card.id, board: board.name, column: column.name, swimlane: lane.name });
    });
    if (report.imported.length && !report.skipped.length) report.status = 'imported';
    else if (report.imported.length) report.status = 'partial';
    return report;
  }

  return {
    VERSION, COLORS, DEFAULT_POMODORO, THEMES, DEFAULT_THEME, LANGS, DEFAULT_LANG, DEFAULT_NAMES, IMPORT_MAX_ITEMS,
    DEFAULT_ARCHIVE_DAYS, REPEAT_FREQS,
    uid, localDate, parseDueDate, dueStatus,
    createBoard, createDefaultState, normalizeState,
    activeBoard, findCard, columnOf, cellCards, columnCount,
    addCard, updateCard, deleteCard, moveCard,
    moveItem, addColumn, updateColumn, deleteColumn, wipExceeded,
    addSwimlane, updateSwimlane, deleteSwimlane, addBoard, deleteBoard, renumberAll,
    archiveCard, archiveColumn, restoreCard, deleteArchived, autoArchive, searchArchive,
    addDays, isoWeekday, occursOn, nextOccurrence, latestOccurrence, setRepeat, deleteRule, runRecurring, ruleOf,
    matchesFilter,
    trackedMs, isWorking, startTimer, startNextPomodoro, stopTimer, advanceTimer, timerDisplayMs,
    formatClock, formatDuration,
    mergeInboxImport,
  };
});
