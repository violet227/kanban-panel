// Card drag and drop on Pointer Events (not HTML5 drag-and-drop, whose ghost image and drop
// effects are hard to control in a transparent always-on-top window). A ghost follows the
// pointer, a placeholder shows where the card will land, the board auto-scrolls near its edges,
// and Esc cancels. A press that never moves is a click.
(function () {
  const START_DISTANCE = 5;
  const EDGE = 48;
  const MAX_SPEED = 18;

  let drag = null; // { cardEl, cardId, ghost, placeholder, dx, dy, x, y, raf, pointerId }
  let press = null;
  let options = null;
  let container = null;

  function attach(root, opts) {
    container = root;
    options = opts;
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', () => cancel());
  }

  function onDown(e) {
    if (e.button !== 0 || drag) return;
    const cardEl = e.target.closest('.card');
    if (!cardEl || e.target.closest('button, input, textarea, select, a')) return;
    press = { cardEl, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
  }

  function onMove(e) {
    if (press && !drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < START_DISTANCE) return;
      begin(press, e);
    }
    if (!drag) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    placeGhost();
    placePlaceholder();
  }

  function onUp(e) {
    if (drag) {
      finish();
      return;
    }
    if (press && press.cardEl.contains(e.target)) options.onClick(press.cardEl.dataset.card);
    press = null;
  }

  function begin(p, e) {
    const rect = p.cardEl.getBoundingClientRect();
    const ghost = p.cardEl.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.style.setProperty('width', `${rect.width}px`);
    document.body.append(ghost);
    const placeholder = document.createElement('div');
    placeholder.className = 'card-placeholder';
    placeholder.style.setProperty('height', `${rect.height}px`);
    p.cardEl.before(placeholder);
    p.cardEl.classList.add('drag-source');
    document.body.classList.add('dragging');
    try { container.setPointerCapture(p.pointerId); } catch (err) { /* pointer already gone */ }
    drag = {
      cardEl: p.cardEl,
      cardId: p.cardEl.dataset.card,
      ghost,
      placeholder,
      dx: p.x - rect.left,
      dy: p.y - rect.top,
      x: e.clientX,
      y: e.clientY,
      pointerId: p.pointerId,
      raf: requestAnimationFrame(autoScroll),
    };
    press = null;
    placeGhost();
  }

  function placeGhost() {
    drag.ghost.style.setProperty('left', `${drag.x - drag.dx}px`);
    drag.ghost.style.setProperty('top', `${drag.y - drag.dy}px`);
  }

  function placePlaceholder() {
    const under = document.elementFromPoint(drag.x, drag.y);
    const cell = under && under.closest('.cell');
    document.querySelectorAll('.cell.drop-target').forEach((c) => c !== cell && c.classList.remove('drop-target'));
    if (!cell) return;
    cell.classList.add('drop-target');
    const cards = [...cell.querySelectorAll('.card:not(.drag-source):not(.filtered-out)')];
    const before = cards.find((c) => {
      const r = c.getBoundingClientRect();
      return drag.y < r.top + r.height / 2;
    });
    const anchor = before || cell.querySelector('.quick-add') || null;
    if (anchor) {
      if (drag.placeholder.nextSibling !== anchor || drag.placeholder.parentElement !== cell) cell.insertBefore(drag.placeholder, anchor);
    } else if (drag.placeholder.parentElement !== cell || drag.placeholder.nextSibling) {
      cell.append(drag.placeholder);
    }
  }

  function autoScroll() {
    if (!drag) return;
    const scroller = options.scroller;
    const r = scroller.getBoundingClientRect();
    const speed = (dist) => (dist < EDGE ? Math.ceil(((EDGE - dist) / EDGE) * MAX_SPEED) : 0);
    const dx = speed(drag.x - r.left) ? -speed(drag.x - r.left) : speed(r.right - drag.x);
    const dy = speed(drag.y - r.top) ? -speed(drag.y - r.top) : speed(r.bottom - drag.y);
    if (dx || dy) {
      scroller.scrollBy(dx, dy);
      placePlaceholder();
    }
    drag.raf = requestAnimationFrame(autoScroll);
  }

  function cleanup() {
    cancelAnimationFrame(drag.raf);
    drag.ghost.remove();
    drag.placeholder.remove();
    drag.cardEl.classList.remove('drag-source');
    document.body.classList.remove('dragging');
    document.querySelectorAll('.cell.drop-target').forEach((c) => c.classList.remove('drop-target'));
    try { container.releasePointerCapture(drag.pointerId); } catch (err) { /* already released */ }
  }

  function finish() {
    const cell = drag.placeholder.parentElement && drag.placeholder.parentElement.closest('.cell');
    let target = null;
    if (cell) {
      let index = 0;
      for (const node of cell.children) {
        if (node === drag.placeholder) break;
        if (node.classList.contains('card') && !node.classList.contains('drag-source')) index++;
      }
      target = { columnId: cell.dataset.col, laneId: cell.dataset.lane, index };
    }
    const cardId = drag.cardId;
    cleanup();
    drag = null;
    if (target) options.onDrop(cardId, target.columnId, target.laneId, target.index);
  }

  /** Abandons a drag in progress; returns true if there was one. */
  function cancel() {
    press = null;
    if (!drag) return false;
    cleanup();
    drag = null;
    return true;
  }

  window.KanbanDnD = { attach, cancel, isDragging: () => !!drag };
})();
