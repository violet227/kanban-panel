// Playful effects that live outside the board grid (settings.fun): confetti when a card is done,
// and the mini clothesline on the collapsed strip — one small square per card due today or
// overdue, and a tomato swinging while a pomodoro runs. Both stay still under reduced motion.
(function () {
  const COLORS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple'];
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- confetti ----------

  let layer = null;

  /** A short burst of paper bits from (x, y), in viewport pixels. */
  function confetti(x, y, count = 26) {
    if (reducedMotion()) return;
    if (!layer || !layer.isConnected) {
      layer = document.createElement('div');
      layer.className = 'confetti';
      layer.setAttribute('aria-hidden', 'true');
      document.body.append(layer);
    }
    const G = 1100; // px/s², a bit floaty: paper, not stones
    for (let i = 0; i < count; i++) {
      const bit = document.createElement('i');
      bit.dataset.color = COLORS[i % COLORS.length];
      if (i % 3 === 0) bit.className = 'round';
      bit.style.setProperty('left', `${x}px`);
      bit.style.setProperty('top', `${y}px`);
      layer.append(bit);
      const angle = (-90 + (Math.random() * 2 - 1) * 62) * (Math.PI / 180); // an upward fan
      const speed = 240 + Math.random() * 300;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed;
      const spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540);
      const duration = 900 + Math.random() * 500;
      const frames = [];
      for (let k = 0; k <= 8; k++) {
        const f = k / 8;
        const s = (f * duration) / 1000;
        const drag = 1 - 0.45 * f; // air slows the sideways drift
        frames.push({
          transform: `translate(${(vx * s * drag).toFixed(1)}px, ${(vy * s + 0.5 * G * s * s).toFixed(1)}px) rotate(${(spin * f).toFixed(0)}deg) rotateY(${(f * 720).toFixed(0)}deg)`,
          opacity: f < 0.7 ? 1 : 1 - (f - 0.7) / 0.3,
        });
      }
      bit.animate(frames, { duration, easing: 'linear', fill: 'forwards' }).onfinish = () => {
        bit.remove();
        if (layer && !layer.children.length) {
          layer.remove();
          layer = null;
        }
      };
    }
  }

  // ---------- strip clothesline ----------

  const STRIP_W = 240;
  const LINE_TOP = 3;   // the line's ends, from the strip's top edge
  const LINE_SAG = 4;   // drop at the middle
  const SQUARE_GAP = 12;
  const MAX_SQUARES = 9;
  const CHARM_X = 22;

  const lineY = (x) => { const f = x / STRIP_W; return LINE_TOP + 4 * LINE_SAG * f * (1 - f); };
  const lineLean = (x) => (Math.atan((4 * LINE_SAG / STRIP_W) * (1 - 2 * x / STRIP_W)) * 180) / Math.PI;

  let painted = '';

  /**
   * Draws the strip's line. model: { squares: [colour …] (cards due today / overdue),
   * charm: null | 'swing' (pomodoro working) | 'rest' (on a break) }.
   */
  function paintStrip(host, model) {
    const squares = model.squares.slice(0, MAX_SQUARES);
    const signature = `${squares.join(',')}|${model.charm || ''}`;
    if (signature === painted && host.childElementCount) return; // the tomato keeps swinging
    painted = signature;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'strip-rope');
    svg.setAttribute('width', String(STRIP_W));
    svg.setAttribute('height', '14');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', `M 0 ${LINE_TOP} Q ${STRIP_W / 2} ${LINE_TOP + 2 * LINE_SAG} ${STRIP_W} ${LINE_TOP}`);
    svg.append(path);
    const parts = [svg];
    squares.forEach((color, i) => {
      const x = STRIP_W / 2 + (i - (squares.length - 1) / 2) * SQUARE_GAP;
      const sq = document.createElement('i');
      sq.className = 'strip-sq';
      sq.dataset.color = color;
      sq.style.setProperty('left', `${x.toFixed(1)}px`);
      sq.style.setProperty('top', `${lineY(x).toFixed(1)}px`);
      sq.style.setProperty('--lean', `${lineLean(x).toFixed(2)}deg`);
      sq.style.setProperty('--delay', `${i * 70}ms`);
      parts.push(sq);
    });
    if (model.charm) {
      const charm = document.createElement('span');
      charm.className = `strip-charm${model.charm === 'swing' ? ' swinging' : ''}`;
      charm.style.setProperty('left', `${CHARM_X}px`);
      charm.style.setProperty('top', `${lineY(CHARM_X).toFixed(1)}px`);
      charm.append(document.createElement('b')); // the tomato; its leaf is ::before
      parts.push(charm);
    }
    host.replaceChildren(...parts);
  }

  window.KanbanFun = { confetti, paintStrip };
})();
