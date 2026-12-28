// Renders the active board: column headers, then for each swimlane a header (only when there is
// more than one lane), its clothesline and one cell per column. The whole grid is rebuilt on every
// change; for a personal board of a few hundred cards that is far below a frame.
//
// Swimlanes are clotheslines, after Hangline (MIT, see NOTICE.md): a thin line sagging as a
// parabola across the board, each column's cards hanging from it by a clip, each at its own small
// tilt, and a card that lands somewhere new swings before it settles. With "playful effects" on
// (settings.fun) a line sags deeper the more cards it carries and springs when one is hung up or
// taken off; done cards come off the line folded, with confetti; an overdue card is rained on and
// a card due today sits in the sun. The maths is in clothesline.js.
(function () {
  const D = window.KanbanDomain;
  const L = window.KanbanLine;
  const I = window.KanbanI18n;
  const { t } = I;
  const { el } = window.KanbanUI;

  let quick = null; // { col, lane, draft } — the quick-add box that is open
  let removeQuickCloser = null;

  const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- clothesline geometry ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ROPE_OVERHANG = 20;  // the line starts and ends this far beyond the board, faded out
  const ROPE_TOP = 12;       // where the line's ends sit inside its svg

  function svgNode(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, String(v));
    return node;
  }

  function ropeSvg() {
    const svg = svgNode('svg', { class: 'rope', 'aria-hidden': 'true' });
    for (const part of ['rope-shadow', 'rope-core', 'rope-highlight']) svg.append(svgNode('path', { class: part }));
    return svg;
  }

  function drawRope(svg, length, sag) {
    const d = `M 0 ${ROPE_TOP} Q ${length / 2} ${(ROPE_TOP + 2 * sag).toFixed(2)} ${length} ${ROPE_TOP}`;
    for (const path of svg.children) path.setAttribute('d', d);
  }

  // The sag each line is drawn at, so a re-render or a spring starts from where the line really is.
  // key "board|lane" → { sag, anim: { svg, cells: [[cell, shape]], from, to, kick, start } | null }
  const lines = new Map();
  let springFrame = 0;

  function sagNow(entry, now) {
    const a = entry.anim;
    return a ? L.springSag(Math.max(0, now - a.start) / 1000, a.from, a.to, a.kick) : entry.sag;
  }

  /** One rAF loop moves every springing line and lets its cards ride along (--bob). */
  function springStep(now) {
    springFrame = 0;
    let running = false;
    for (const entry of lines.values()) {
      const a = entry.anim;
      if (!a) continue;
      const done = (now - a.start) / 1000 >= L.SPRING_TIME || !a.svg.isConnected;
      const sag = done ? a.to : sagNow(entry, now);
      entry.sag = sag;
      if (a.svg.isConnected) drawRope(a.svg, a.length, sag);
      for (const [cell, shape] of a.cells) {
        if (done) cell.style.removeProperty('--bob');
        else cell.style.setProperty('--bob', `${((sag - a.to) * shape).toFixed(2)}px`);
      }
      if (done) entry.anim = null;
      else running = true;
    }
    if (running) springFrame = requestAnimationFrame(springStep);
  }

  /** Draws every line at the grid's real width and lowers each cell to where its line passes. */
  function layoutRopes(container) {
    const grid = container.querySelector('.grid');
    if (!grid) return;
    const width = grid.offsetWidth;
    if (!width) return;
    const length = width + 2 * ROPE_OVERHANG;
    const weighted = grid.dataset.weighted === 'true';
    const springy = weighted && !reducedMotion();
    const now = performance.now();
    for (const row of grid.querySelectorAll('.lane-rope')) {
      const lane = row.dataset.lane;
      const key = `${grid.dataset.board}|${lane}`;
      const svg = row.querySelector('.rope');
      const sag = L.sagFor(length, Number(row.dataset.load), weighted);
      svg.setAttribute('width', String(length));
      svg.setAttribute('height', String(Math.ceil(ROPE_TOP + sag + 12)));
      const cells = [];
      for (const cell of grid.querySelectorAll(`.cell[data-lane="${CSS.escape(lane)}"]`)) {
        const x = cell.offsetLeft + cell.offsetWidth / 2 + ROPE_OVERHANG;
        cell.style.setProperty('--hang', `${L.ropeDrop(x, length, sag).toFixed(1)}px`);
        cell.style.setProperty('--lean', `${L.ropeLean(x, length, sag).toFixed(2)}deg`);
        cells.push([cell, L.dropShape(x, length)]);
      }
      const kick = Number(row.dataset.kick) || 0;
      delete row.dataset.kick;
      const entry = lines.get(key);
      const from = entry ? sagNow(entry, now) : sag;
      if (springy && entry && (kick || entry.anim)) {
        // Hung up or taken off, or still springing from the last change: spring from where the
        // line is now to its new sag.
        entry.anim = { svg, cells, length, from, to: sag, kick, start: now };
        drawRope(svg, length, from);
        for (const [cell, shape] of cells) cell.style.setProperty('--bob', `${((from - sag) * shape).toFixed(2)}px`);
        if (!springFrame) springFrame = requestAnimationFrame(springStep);
      } else {
        lines.set(key, { sag, anim: null });
        drawRope(svg, length, sag);
      }
    }
  }

  // Cards that land in a new place (added, dropped, imported) swing; nothing else moves.
  const placed = new Map(); // board id → Map(card id → "column|lane|index")
  let resizeObserver = null;

  // ---------- weather (playful effects) ----------

  function weatherNode(kind) {
    const wrap = el('span', { class: `weather ${kind}`, 'aria-hidden': 'true' });
    if (kind === 'rain') {
      const cloud = svgNode('svg', { class: 'cloud', viewBox: '0 0 28 16', width: 32, height: 18 });
      for (const [cx, cy, r] of [[8, 10, 4.4], [14, 7, 6], [20.2, 9.6, 4.4]]) cloud.append(svgNode('circle', { cx, cy, r }));
      cloud.append(svgNode('rect', { x: 8, y: 9.4, width: 12.2, height: 5, rx: 1 }));
      wrap.append(cloud, el('i'), el('i'), el('i'));
    } else {
      const sun = svgNode('svg', { class: 'sun-disc', viewBox: '0 0 20 20', width: 23, height: 23 });
      const rays = svgNode('g', { class: 'rays' });
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        rays.append(svgNode('line', {
          x1: (10 + Math.cos(a) * 6.4).toFixed(2), y1: (10 + Math.sin(a) * 6.4).toFixed(2),
          x2: (10 + Math.cos(a) * 8.6).toFixed(2), y2: (10 + Math.sin(a) * 8.6).toFixed(2),
        }));
      }
      sun.append(rays, svgNode('circle', { class: 'core', cx: 10, cy: 10, r: 4.3 }));
      wrap.append(sun);
    }
    return wrap;
  }

  function dueLabel(card, now) {
    const today = D.localDate(now);
    const tomorrow = D.localDate(now + 86400000);
    if (card.dueDate === today) return t('card.today');
    if (card.dueDate === tomorrow) return t('card.tomorrow');
    const md = card.dueDate.slice(5).replace('-', '/');
    return card.dueDate.slice(0, 4) === today.slice(0, 4) ? md : card.dueDate.replace(/-/g, '/');
  }

  /** motion: { swing, stow } — the card just landed somewhere new / just went into a done column. */
  function cardNode(card, board, ctx, motion) {
    const col = D.columnOf(board, card.columnId);
    const done = !!(col && col.done);
    const folded = done && !!ctx.fun; // off the line, folded away
    const meta = el('div', { class: 'card-meta' });
    let weather = null;
    if (card.dueDate) {
      const status = D.dueStatus(card, ctx.now, done);
      if (ctx.fun && status === 'overdue') weather = 'rain';
      if (ctx.fun && status === 'today') weather = 'sun';
      meta.append(el('span', { class: `chip${status ? ` due-${status}` : ''}`, title: t('card.dueOn', { date: card.dueDate }) }, `📅 ${dueLabel(card, ctx.now)}`));
    }
    if (card.subtasks.length) {
      const n = card.subtasks.filter((s) => s.done).length;
      meta.append(el('span', { class: `chip${n === card.subtasks.length ? ' subs-done' : ''}`, title: t('card.subtasks') }, `☑ ${n}/${card.subtasks.length}`));
    }
    const running = ctx.timer && ctx.timer.cardId === card.id;
    if (running) {
      const icon = ctx.timer.kind === 'stopwatch' ? '⏱' : '🍅';
      meta.append(el('span', { class: 'chip running', title: t('card.timing') }, `${icon} ${D.formatClock(D.timerDisplayMs(ctx.timer, ctx.now))}`));
    }
    const rule = card.recurringId ? D.ruleOf(board, card) : null;
    if (rule) meta.append(el('span', { class: 'chip repeat', title: t('repeat.chip', { rule: I.repeatLabel(rule) }) }, '↻'));
    const tracked = D.trackedMs(card, ctx.timer, ctx.now);
    if (tracked >= 60000 && !running) meta.append(el('span', { class: 'chip', title: t('card.tracked') }, `⌛ ${D.formatDuration(tracked, I.getLanguage())}`));

    const visible = D.matchesFilter(card, ctx.filter, ctx.now, done);
    const classes = ['card'];
    if (done) classes.push('is-done');
    if (folded) classes.push('folded');
    if (!visible) classes.push('filtered-out');
    if (weather) classes.push(weather === 'rain' ? 'rainy' : 'sunny');
    if (motion.stow) classes.push('stow');
    else if (motion.swing) classes.push('swing');
    const node = el('article', {
      class: classes.join(' '),
      tabindex: '0',
      dataset: { card: card.id, color: card.color },
      'aria-label': card.title,
      on: { keydown: (e) => { if (e.key === 'Enter') ctx.handlers.openCard(card.id); } },
    }, el('div', { class: 'card-title' }, card.title), meta, weather ? weatherNode(weather) : null);
    node.style.setProperty('--tilt', `${L.tiltFor(card.id).toFixed(2)}deg`);
    if (motion.stow || motion.swing) {
      node.addEventListener('animationend', (e) => {
        if (e.target === node && !e.pseudoElement) node.classList.remove('swing', 'stow');
      });
    }
    return node;
  }

  function quickAdd(colId, laneId, ctx) {
    const wrap = el('div', { class: 'quick-add' });
    if (!quick || quick.col !== colId || quick.lane !== laneId) {
      wrap.append(el('button', {
        class: 'quick-add-btn', type: 'button',
        on: { click: () => { openQuick(colId, laneId); ctx.handlers.rerender(); } },
      }, t('card.add')));
      return wrap;
    }
    const input = el('textarea', { class: 'quick-add-input', placeholder: t('card.quickPlaceholder'), props: { value: quick.draft || '' } });
    input.addEventListener('input', () => { quick.draft = input.value; });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey) return;
      if (e.isComposing || e.keyCode === 229) return; // IME composition is not a submit
      e.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      quick.draft = '';
      ctx.handlers.addCard(colId, laneId, title);
    });
    input.addEventListener('blur', () => {
      setTimeout(() => {
        if (!input.isConnected) return; // replaced by a re-render, not a real blur
        if (quick && quick.col === colId && quick.lane === laneId && !input.value.trim() && document.activeElement !== input) {
          closeQuick();
          ctx.handlers.rerender();
        }
      }, 120);
    });
    wrap.append(input);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    return wrap;
  }

  function openQuick(col, lane) {
    closeQuick();
    quick = { col, lane, draft: '' };
    removeQuickCloser = window.KanbanUI.pushCloser(() => {
      closeQuick();
      window.dispatchEvent(new Event('kanban:rerender'));
    });
  }

  function closeQuick() {
    quick = null;
    if (removeQuickCloser) removeQuickCloser();
    removeQuickCloser = null;
  }

  /** Where every card is now ("column|lane|index"); a folded lane keeps what it had. */
  function placements(board, before, foldedLanes) {
    const now = new Map();
    for (const lane of board.swimlanes) {
      if (foldedLanes.has(lane.id)) {
        for (const card of board.cards) if (card.swimlaneId === lane.id && before && before.has(card.id)) now.set(card.id, before.get(card.id));
        continue;
      }
      for (const col of board.columns) {
        D.cellCards(board, col.id, lane.id).forEach((card, index) => now.set(card.id, `${col.id}|${lane.id}|${index}`));
      }
    }
    return now;
  }

  /** Confetti from the top of each card that just went into a done column. */
  function celebrate(nodes) {
    const fun = window.KanbanFun;
    if (!nodes.length || !fun || reducedMotion()) return;
    setTimeout(() => {
      for (const node of nodes) {
        if (!node.isConnected || !node.offsetParent) continue;
        const r = node.getBoundingClientRect();
        fun.confetti(r.left + r.width / 2, r.top + 4);
      }
    }, 170); // as the clip lets go
  }

  function render(container, state, ctx) {
    const board = D.activeBoard(state);
    const fun = !!ctx.fun;
    const before = placed.get(board.id); // undefined on this board's first render: nothing moves
    const showLanes = board.swimlanes.length > 1;
    const foldedLanes = new Set(showLanes ? board.swimlanes.filter((l) => l.collapsed).map((l) => l.id) : []);
    const doneColumns = new Set(fun ? board.columns.filter((c) => c.done).map((c) => c.id) : []);
    const now = placements(board, before, foldedLanes);
    const changes = L.diffPlacements(before || null, now, doneColumns);
    const stowedNodes = [];

    const grid = el('div', { class: 'grid', dataset: { board: board.id, weighted: String(fun) } });
    grid.style.setProperty('--cols', String(board.columns.length));

    for (const col of board.columns) {
      const count = D.columnCount(board, col.id);
      const over = D.wipExceeded(board, col);
      grid.append(el('div', {
        class: `col-head${col.done ? ' is-done' : ''}${over ? ' over-wip' : ''}`,
        dataset: { col: col.id },
        title: over ? t('col.overWip', { n: col.wipLimit }) : null,
      },
      el('span', { class: 'col-name' }, col.name),
      el('span', { class: 'col-count' }, col.wipLimit ? `${count}/${col.wipLimit}` : String(count)),
      el('button', { class: 'mini-btn', type: 'button', title: t('col.settings'), 'aria-label': t('col.settingsFor', { name: col.name }), on: { click: (e) => ctx.handlers.columnMenu(col.id, e.currentTarget) } }, '⋯')));
    }

    for (const lane of board.swimlanes) {
      const folded = foldedLanes.has(lane.id);
      if (showLanes) {
        const n = board.cards.filter((c) => c.swimlaneId === lane.id).length;
        grid.append(el('div', { class: `lane-head${folded ? ' collapsed' : ''}`, dataset: { lane: lane.id } },
          el('button', { class: 'lane-toggle', type: 'button', 'aria-expanded': String(!folded), on: { click: () => ctx.handlers.toggleLane(lane.id) } },
            el('span', { class: 'lane-chevron', 'aria-hidden': 'true' }, '▾'),
            el('span', { class: 'lane-name' }, lane.name),
            el('span', { class: 'lane-count' }, String(n))),
          el('button', { class: 'mini-btn', type: 'button', title: t('lane.settings'), 'aria-label': t('lane.settingsFor', { name: lane.name }), on: { click: (e) => ctx.handlers.laneMenu(lane.id, e.currentTarget) } }, '⋯')));
      }
      // The line's load: the cards you can see hanging on it (done ones are folded away).
      const load = folded ? 0 : board.cards.filter((c) => {
        if (c.swimlaneId !== lane.id || doneColumns.has(c.columnId)) return false;
        const col = D.columnOf(board, c.columnId);
        return D.matchesFilter(c, ctx.filter, ctx.now, !!(col && col.done));
      }).length;
      const kick = changes.kicks.get(lane.id);
      grid.append(el('div', {
        class: `lane-rope${showLanes ? '' : ' only'}${folded ? ' collapsed' : ''}`,
        dataset: kick ? { lane: lane.id, load: String(load), kick: String(kick) } : { lane: lane.id, load: String(load) },
      }, ropeSvg()));
      if (folded) continue;
      for (const col of board.columns) {
        const cell = el('div', { class: `cell${doneColumns.has(col.id) ? ' basket' : ''}`, dataset: { col: col.id, lane: lane.id } });
        for (const card of D.cellCards(board, col.id, lane.id)) {
          const motion = { swing: changes.swung.has(card.id), stow: changes.stowed.has(card.id) };
          const node = cardNode(card, board, ctx, motion);
          if (motion.stow && !node.classList.contains('filtered-out')) stowedNodes.push(node);
          cell.append(node);
        }
        cell.append(quickAdd(col.id, lane.id, ctx));
        grid.append(cell);
      }
    }
    placed.set(board.id, now);
    container.replaceChildren(grid);
    layoutRopes(container);
    celebrate(stowedNodes);
    if (!resizeObserver && typeof ResizeObserver === 'function') {
      // The panel grows from the strip and the window can change display: redraw the lines.
      resizeObserver = new ResizeObserver(() => layoutRopes(container));
      resizeObserver.observe(container);
    }
  }

  window.KanbanBoard = { render, layoutRopes, openQuick, closeQuick, isQuickOpen: () => !!quick, _springing: () => [...lines.values()].some((e) => e.anim), _lineSag: (lane) => { const g = document.querySelector('.grid'); const e = g && lines.get(`${g.dataset.board}|${lane}`); return e ? e.sag : null; } };
})();
