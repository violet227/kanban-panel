// Undo / redo for board content (state.boards), shared by the renderer and the unit tests (UMD).
//
// Each user action is recorded as a diff between the boards before and after it: entities (boards,
// columns, lanes, cards, archived cards, repeat rules) that were added or removed, and for the ones
// that changed only the fields that changed, with their old and new values. Undo puts back exactly
// those fields. Changes made in between by the app itself (timer logs, inbox imports, auto archive,
// repeat cards) are not part of any entry, so undoing an older action keeps them.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KanbanHistory = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LIMIT = 50;
  const COALESCE_MS = 3000; // typing into the same field within this long is one step
  const BOARD_LISTS = ['columns', 'swimlanes', 'cards', 'archive', 'recurring'];
  const ORDERED = new Set(['boards', 'columns', 'swimlanes']); // where array order means something

  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isEmpty = (d) => !d || (!d.added.length && !d.removed.length && !d.changed.length && !d.order);

  /** Diff of two arrays of objects with ids; `nested` keys are diffed as lists of their own. */
  function diffList(before, after, nested, ordered) {
    const b = Array.isArray(before) ? before : [];
    const a = Array.isArray(after) ? after : [];
    const bIds = new Map(b.map((x, i) => [x.id, i]));
    const aIds = new Map(a.map((x, i) => [x.id, i]));
    const d = { added: [], removed: [], changed: [], order: null };
    a.forEach((x, index) => { if (!bIds.has(x.id)) d.added.push({ id: x.id, index, value: clone(x) }); });
    b.forEach((x, index) => { if (!aIds.has(x.id)) d.removed.push({ id: x.id, index, value: clone(x) }); });
    for (const x of a) {
      if (!bIds.has(x.id)) continue;
      const old = b[bIds.get(x.id)];
      const change = { id: x.id, before: {}, after: {}, nested: {} };
      let any = false;
      for (const key of new Set([...Object.keys(old), ...Object.keys(x)])) {
        if (nested.includes(key)) continue;
        if (!same(old[key], x[key])) {
          change.before[key] = clone(old[key]);
          change.after[key] = clone(x[key]);
          any = true;
        }
      }
      for (const key of nested) {
        const sub = diffList(old[key], x[key], [], ORDERED.has(key));
        if (!isEmpty(sub)) {
          change.nested[key] = sub;
          any = true;
        }
      }
      if (any) d.changed.push(change);
    }
    if (ordered) {
      const common = (list, other) => list.map((x) => x.id).filter((id) => other.has(id));
      const bo = common(b, aIds);
      const ao = common(a, bIds);
      if (!same(bo, ao)) d.order = { before: b.map((x) => x.id), after: a.map((x) => x.id) };
    }
    return d;
  }

  /** The diff of an action on the boards. */
  const diffBoards = (before, after) => diffList(before, after, BOARD_LISTS, true);

  /** Applies a diff to `list` in place, backwards ('undo') or forwards ('redo'). */
  function applyList(list, d, dir) {
    const undo = dir === 'undo';
    const drop = new Set((undo ? d.added : d.removed).map((x) => x.id));
    for (let i = list.length - 1; i >= 0; i--) if (drop.has(list[i].id)) list.splice(i, 1);
    const put = [...(undo ? d.removed : d.added)].sort((x, y) => x.index - y.index);
    for (const x of put) {
      if (list.some((y) => y.id === x.id)) continue;
      list.splice(Math.min(x.index, list.length), 0, clone(x.value));
    }
    for (const c of d.changed) {
      const obj = list.find((y) => y.id === c.id);
      if (!obj) continue; // gone since (deleted or archived): nothing to put back on
      const values = undo ? c.before : c.after;
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) delete obj[key];
        else obj[key] = clone(value);
      }
      for (const [key, sub] of Object.entries(c.nested || {})) {
        if (!Array.isArray(obj[key])) obj[key] = [];
        applyList(obj[key], sub, dir);
      }
    }
    if (d.order) {
      const target = undo ? d.order.before : d.order.after;
      const rank = new Map(target.map((id, i) => [id, i]));
      const keyed = list.map((x, i) => ({ x, r: rank.has(x.id) ? rank.get(x.id) : target.length + i }));
      keyed.sort((p, q) => p.r - q.r);
      keyed.forEach((k, i) => { list[i] = k.x; });
    }
  }

  /**
   * One history per app. `baseline` is the boards as of the last record/sync, so a diff can be
   * taken after each change. record(): a user action; sync(): the app changed something itself.
   */
  function createHistory(limit = LIMIT) {
    let baseline = [];
    let baseActive = null;
    let undoStack = [];
    let redoStack = [];

    function sync(state) {
      baseline = clone(state.boards);
      baseActive = state.activeBoardId;
      const top = undoStack[undoStack.length - 1];
      if (top) top.base = null; // something else happened: typing after this is a new step
    }

    /** Records the change since the last record/sync; returns the entry, or null if nothing changed. */
    function record(state, { label = '', key = null, now = Date.now() } = {}) {
      const top = undoStack[undoStack.length - 1];
      if (key && top && top.key === key && top.base && now - top.at < COALESCE_MS) {
        top.diff = diffBoards(top.base, state.boards);
        top.at = now;
        baseline = clone(state.boards);
        baseActive = state.activeBoardId;
        redoStack = [];
        if (isEmpty(top.diff)) undoStack.pop(); // typed back to where it was
        return top;
      }
      const diff = diffBoards(baseline, state.boards);
      if (isEmpty(diff)) {
        sync(state);
        return null;
      }
      if (top) top.base = null;
      const entry = { label, key, diff, at: now, board: baseActive, base: key ? baseline : null };
      undoStack.push(entry);
      if (undoStack.length > limit) undoStack = undoStack.slice(-limit);
      redoStack = [];
      baseline = clone(state.boards);
      baseActive = state.activeBoardId;
      return entry;
    }

    /** Undoes or redoes the top entry, or (a toast's 撤销) that entry even with others after it. */
    function step(state, from, to, dir, wanted) {
      let entry;
      if (wanted) {
        const i = from.indexOf(wanted);
        if (i < 0) return null; // already undone, or dropped off the end
        entry = from.splice(i, 1)[0];
      } else {
        entry = from.pop();
      }
      if (!entry) return null;
      entry.base = null;
      applyList(state.boards, entry.diff, dir);
      to.push(entry);
      if (entry.board && state.boards.some((b) => b.id === entry.board)) state.activeBoardId = entry.board;
      if (!state.boards.some((b) => b.id === state.activeBoardId) && state.boards.length) state.activeBoardId = state.boards[0].id;
      baseline = clone(state.boards);
      baseActive = state.activeBoardId;
      return entry;
    }

    return {
      sync,
      record,
      undo: (state, entry) => step(state, undoStack, redoStack, 'undo', entry),
      redo: (state) => step(state, redoStack, undoStack, 'redo'),
      canUndo: () => undoStack.length > 0,
      canRedo: () => redoStack.length > 0,
      size: () => undoStack.length,
      clear: () => { undoStack = []; redoStack = []; },
    };
  }

  return { LIMIT, COALESCE_MS, diffBoards, applyList, createHistory };
});
