// Clothesline maths, shared by the board (renderer) and the unit tests (node). Pure functions, no
// DOM. The look follows Hangline (MIT, see NOTICE.md): a line sagging as a parabola, cards hanging
// from it by clips, a small tilt per card, and a spring when something is hung up or taken down.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KanbanLine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_TILT = 1.0; // own tilt, degrees either way, on top of the line's slope

  /** How many cards it takes to pull a line most of the way down. */
  const LOAD_SCALE = 8;

  /**
   * Sag at the middle of a line this long carrying `load` cards.
   * Plain: min(18, 1.1 %) — Hangline uses min(30, 1.8 %) for 150 px photos, and cards are up to
   * three times wider, so an unloaded line hangs flatter or it would cut across their corners.
   * Weighted ("playful effects"): an empty line is nearly taut and each card pulls it down a little
   * more, easing towards Hangline's 30 px, so the heaviest swimlane shows at a glance.
   */
  function sagFor(length, load, weighted) {
    if (!(length > 0)) return 0;
    if (!weighted) return Math.min(18, length * 0.011);
    const light = Math.min(6, length * 0.004);
    const heavy = Math.min(30, length * 0.018);
    const n = Math.max(0, Number(load) || 0);
    return light + (heavy - light) * (1 - Math.exp(-n / LOAD_SCALE));
  }

  /** Fraction (0 … 1) of the full sag the line has dropped at x: 4 f (1 − f). */
  function dropShape(x, length) {
    if (!(length > 0)) return 0;
    const f = Math.min(1, Math.max(0, x / length));
    return 4 * f * (1 - f);
  }

  /** How far below its ends the line is at x (0 … length). */
  const ropeDrop = (x, length, sag) => sag * dropShape(x, length);

  /** The line's slope at x as an angle in degrees (clockwise positive): cards hang along it. */
  function ropeLean(x, length, sag) {
    if (!(length > 0)) return 0;
    const f = Math.min(1, Math.max(0, x / length));
    return (Math.atan((4 * sag / length) * (1 - 2 * f)) * 180) / Math.PI;
  }

  /** A stable small tilt per card, so a re-render never makes it jump. */
  function tiltFor(id) {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
    return (((h >>> 0) % 1000) / 999 * 2 - 1) * MAX_TILT;
  }

  // A damped spring for the line's sag: it starts where it was (`from`), settles at `to`, and a
  // card hung on (kick > 0) throws it down first, one taken off (kick < 0) lets it bounce up.
  const SPRING_PERIOD = 0.62; // s
  const SPRING_DECAY = 0.36;  // s, amplitude falls by e every this long
  const SPRING_TIME = 1.8;    // s, after this the line is still
  const KICK_PX = 5;

  function springSag(t, from, to, kick) {
    if (t >= SPRING_TIME) return to;
    const w = (2 * Math.PI) / SPRING_PERIOD;
    const e = Math.exp(-t / SPRING_DECAY);
    return to + (from - to) * e * Math.cos(w * t) + Math.sign(kick || 0) * KICK_PX * e * Math.sin(w * t);
  }

  /**
   * What changed between two renders of a board. `before`/`after` map card id → "column|lane|index"
   * (`before` is null on a board's first render: nothing changed). Cards in a done column are off
   * the line, folded away (`doneColumns` holds those column ids). Returns, per lane, +1 when a card
   * was hung on its line or −1 when cards were only taken off; the cards just moved from a work
   * column into a done one; and the cards that landed somewhere new and swing.
   */
  function diffPlacements(before, after, doneColumns) {
    const kicks = new Map();
    const stowed = new Set();
    const swung = new Set();
    if (!before) return { kicks, stowed, swung };
    const split = (where) => {
      if (!where) return null;
      const [col, lane] = where.split('|');
      return { col, lane, onLine: !doneColumns.has(col) };
    };
    const takenDown = (lane) => { if (!kicks.has(lane)) kicks.set(lane, -1); };
    for (const [id, where] of after) {
      const prevWhere = before.get(id);
      if (prevWhere === where) continue;
      swung.add(id);
      const now = split(where);
      const prev = split(prevWhere);
      const moved = !prev || prev.col !== now.col || prev.lane !== now.lane;
      if (now.onLine && moved) kicks.set(now.lane, 1);
      // Only finishing a card celebrates: moved here from a work column. A card that appears in a
      // done column (added there, restored from the archive, brought back by an undo) just lies there.
      if (!now.onLine && prev && prev.onLine) stowed.add(id);
    }
    for (const [id, where] of before) {
      const prev = split(where);
      if (!prev.onLine) continue;
      const now = split(after.get(id));
      if (!now || now.lane !== prev.lane || !now.onLine) takenDown(prev.lane);
    }
    return { kicks, stowed, swung };
  }

  return {
    MAX_TILT, LOAD_SCALE, SPRING_TIME, KICK_PX,
    sagFor, dropShape, ropeDrop, ropeLean, tiltFor, springSag, diffPlacements,
  };
});
