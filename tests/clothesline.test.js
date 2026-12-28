const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../renderer/clothesline.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('plain lines keep the old sag; weighted lines sink with their load', () => {
  near(L.sagFor(1000, 0, false), 11);
  near(L.sagFor(3000, 50, false), 18);
  assert.equal(L.sagFor(0, 5, true), 0);
  const sags = [0, 1, 3, 6, 10, 20, 60].map((n) => L.sagFor(1740, n, true));
  near(sags[0], 6);
  for (let i = 1; i < sags.length; i++) assert.ok(sags[i] > sags[i - 1], `load ${i} sinks deeper`);
  assert.ok(sags[sags.length - 1] < 30, 'never past Hangline\'s 30 px');
  assert.ok(sags[4] > 21 && sags[4] < 24, `ten cards pull most of the way: ${sags[4]}`);
  // a short board hangs flatter for the same load
  assert.ok(L.sagFor(700, 10, true) < L.sagFor(1740, 10, true));
});

test('drop and lean follow the parabola', () => {
  near(L.ropeDrop(0, 1000, 20), 0);
  near(L.ropeDrop(500, 1000, 20), 20);
  near(L.ropeDrop(250, 1000, 20), 15);
  near(L.ropeLean(500, 1000, 20), 0);
  assert.ok(L.ropeLean(100, 1000, 20) > 0, 'left half slopes down to the right');
  near(L.ropeLean(100, 1000, 20), -L.ropeLean(900, 1000, 20));
  near(L.dropShape(-5, 100), 0);
  near(L.dropShape(50, 100), 1);
});

test('tilt is stable per card and small', () => {
  assert.equal(L.tiltFor('card_abc'), L.tiltFor('card_abc'));
  for (const id of ['a', 'b', 'card_1', 'card_2', 'x'.repeat(40)]) assert.ok(Math.abs(L.tiltFor(id)) <= L.MAX_TILT);
});

test('the spring starts where the line was, kicks the right way and settles', () => {
  near(L.springSag(0, 12, 16, 1), 12);
  assert.equal(L.springSag(L.SPRING_TIME, 12, 16, 1), 16);
  // hung on: dips below the new sag before settling; taken off: bounces above it
  const dipped = Math.max(...Array.from({ length: 60 }, (_, i) => L.springSag(i / 60, 16, 16, 1)));
  assert.ok(dipped > 16 + 2, `a card hung on pulls the line down: ${dipped}`);
  const lifted = Math.min(...Array.from({ length: 60 }, (_, i) => L.springSag(i / 60, 16, 16, -1)));
  assert.ok(lifted < 16 - 2, `a card taken off lets it bounce up: ${lifted}`);
  assert.ok(Math.abs(L.springSag(1.5, 10, 16, 1) - 16) < 0.2, 'nearly still after 1.5 s');
});

test('diffPlacements: kicks, done cards and swings', () => {
  const done = new Set(['cD']);
  const m = (entries) => new Map(entries);
  // first render of a board: nothing moves
  const first = L.diffPlacements(null, m([['a', 'c1|l1|0']]), done);
  assert.equal(first.kicks.size + first.stowed.size + first.swung.size, 0);

  const before = m([['a', 'c1|l1|0'], ['b', 'c1|l1|1'], ['c', 'c2|l2|0'], ['d', 'cD|l1|0']]);
  // a moves to another column on the same line; c is deleted; a new card e is added in l2
  const after = m([['a', 'c2|l1|0'], ['b', 'c1|l1|0'], ['d', 'cD|l1|0'], ['e', 'c1|l2|0']]);
  const r = L.diffPlacements(before, after, done);
  assert.equal(r.kicks.get('l1'), 1, 'a was hung up again on l1');
  assert.equal(r.kicks.get('l2'), 1, 'e hung on l2 outweighs c taken off');
  assert.deepEqual([...r.swung].sort(), ['a', 'b', 'e'], 'b only moved up a slot, it swings too');
  assert.equal(r.stowed.size, 0);

  // a goes into the done column: it comes off the line (kick up) and is stowed
  const r2 = L.diffPlacements(after, m([['a', 'cD|l1|1'], ['b', 'c1|l1|0'], ['d', 'cD|l1|0'], ['e', 'c1|l2|0']]), done);
  assert.equal(r2.kicks.get('l1'), -1);
  assert.deepEqual([...r2.stowed], ['a']);
  assert.ok(!r2.kicks.has('l2'));

  // reordering inside the done column stows nothing and does not touch the line
  const r3 = L.diffPlacements(m([['a', 'cD|l1|0'], ['d', 'cD|l1|1']]), m([['a', 'cD|l1|1'], ['d', 'cD|l1|0']]), done);
  assert.equal(r3.stowed.size, 0);
  assert.equal(r3.kicks.size, 0);
  assert.equal(r3.swung.size, 2);

  // taken out of done and hung up again: kick down, not stowed
  const r4 = L.diffPlacements(m([['a', 'cD|l1|0']]), m([['a', 'c1|l1|0']]), done);
  assert.equal(r4.kicks.get('l1'), 1);
  assert.equal(r4.stowed.size, 0);

  // a card that just appears in the done column (added there, restored, undone) is not celebrated
  const r5 = L.diffPlacements(m([]), m([['n', 'cD|l1|0']]), done);
  assert.equal(r5.stowed.size, 0);
  assert.equal(r5.kicks.size, 0);
});

test('fun setting defaults on and survives normalisation', () => {
  const D = require('../renderer/domain.js');
  assert.equal(D.createDefaultState().settings.fun, true);
  const s = D.createDefaultState();
  const norm = (fun) => D.normalizeState({ ...JSON.parse(JSON.stringify(s)), settings: { fun } }).settings.fun;
  assert.equal(norm(false), false);
  assert.equal(norm(true), true);
  assert.equal(norm(undefined), true);
  assert.equal(norm('nope'), true);
});
