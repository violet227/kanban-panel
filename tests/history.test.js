const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../renderer/domain.js');
const H = require('../renderer/history.js');

const NOW = Date.UTC(2026, 11, 23, 4, 0, 0);

function setup() {
  const state = D.createDefaultState();
  const board = D.activeBoard(state);
  const [todo, today, , done] = board.columns;
  const lane = board.swimlanes[0].id;
  const a = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane }, NOW);
  const b = D.addCard(board, { title: 'B', columnId: todo.id, swimlaneId: lane }, NOW);
  const h = H.createHistory();
  h.sync(state);
  return { state, board, todo, today, done, lane, a, b, h };
}

const titles = (board, colId) => D.cellCards(board, colId, board.swimlanes[0].id).map((c) => c.title);

test('undo and redo a delete', () => {
  const { state, board, todo, a, h } = setup();
  D.deleteCard(state, board, a.id);
  assert.equal(h.record(state, { label: 'delete' }).label, 'delete');
  assert.deepEqual(titles(board, todo.id), ['B']);
  h.undo(state);
  assert.deepEqual(titles(board, todo.id), ['A', 'B']);
  assert.ok(h.canRedo());
  h.redo(state);
  assert.deepEqual(titles(board, todo.id), ['B']);
});

test('undo a move puts the card and its neighbours back, completion included', () => {
  const { state, board, todo, done, lane, a, h } = setup();
  D.moveCard(board, a.id, done.id, lane, 0, NOW + 1000);
  h.record(state, { label: 'move' });
  assert.ok(board.cards.find((c) => c.id === a.id).completedAt);
  h.undo(state);
  const card = board.cards.find((c) => c.id === a.id);
  assert.equal(card.columnId, todo.id);
  assert.equal(card.completedAt, null);
  assert.deepEqual(titles(board, todo.id), ['A', 'B']);
});

test('an undo keeps what the app changed meanwhile (timer log, inbox, other fields)', () => {
  const { state, board, a, b, h } = setup();
  D.updateCard(board, a.id, { title: 'A renamed' }, NOW);
  h.record(state, { label: 'rename' });
  // the app logs time on A and imports a card: not undo steps
  board.cards.find((c) => c.id === a.id).timeLog.push({ start: NOW, end: NOW + 60000, kind: 'manual' });
  D.mergeInboxImport(state, [{ title: 'From inbox' }], { fileHash: 'abc', now: NOW });
  h.sync(state);
  h.undo(state);
  const card = board.cards.find((c) => c.id === a.id);
  assert.equal(card.title, 'A');
  assert.equal(card.timeLog.length, 1, 'the time logged after the rename stays');
  assert.ok(board.cards.some((c) => c.title === 'From inbox'), 'the imported card stays');
  assert.ok(board.cards.some((c) => c.id === b.id));
});

test('typing into one field is one step; another field or a pause is another', () => {
  const { state, board, a, h } = setup();
  for (const [i, title] of ['A1', 'A12', 'A123'].entries()) {
    D.updateCard(board, a.id, { title }, NOW);
    h.record(state, { label: 'title', key: `card:${a.id}:title`, now: NOW + i * 500 });
  }
  assert.equal(h.size(), 1);
  D.updateCard(board, a.id, { description: 'x' }, NOW);
  h.record(state, { label: 'desc', key: `card:${a.id}:description`, now: NOW + 2000 });
  D.updateCard(board, a.id, { title: 'A1234' }, NOW);
  h.record(state, { label: 'title', key: `card:${a.id}:title`, now: NOW + 2500 });
  assert.equal(h.size(), 3);
  h.undo(state);
  h.undo(state);
  h.undo(state);
  assert.equal(board.cards.find((c) => c.id === a.id).title, 'A');
  assert.equal(board.cards.find((c) => c.id === a.id).description, '');
  // after a pause the next keystroke starts a new step
  D.updateCard(board, a.id, { title: 'Z' }, NOW);
  h.record(state, { label: 'title', key: `card:${a.id}:title`, now: NOW + 10000 });
  D.updateCard(board, a.id, { title: 'ZZ' }, NOW);
  h.record(state, { label: 'title', key: `card:${a.id}:title`, now: NOW + 10000 + H.COALESCE_MS + 1 });
  assert.equal(h.size(), 2);
});

test('board, column and lane edits undo, order included; the board comes back active', () => {
  const { state, board, h } = setup();
  const second = D.addBoard(state, 'Second');
  h.record(state, { label: 'add board' });
  state.activeBoardId = board.id;
  h.sync(state);
  D.deleteBoard(state, board.id);
  h.record(state, { label: 'delete board' });
  assert.equal(state.boards.length, 1);
  h.undo(state);
  assert.deepEqual(state.boards.map((b) => b.name), [board.name, 'Second']);
  assert.equal(state.activeBoardId, board.id);
  const b0 = D.activeBoard(state);
  const names = b0.columns.map((c) => c.name);
  D.moveItem(b0.columns, b0.columns[0].id, 2);
  h.record(state, { label: 'move column' });
  D.addSwimlane(b0, 'Lane 2');
  h.record(state, { label: 'add lane' });
  h.undo(state);
  h.undo(state);
  assert.deepEqual(b0.columns.map((c) => c.name), names);
  assert.equal(b0.swimlanes.length, 1);
  assert.ok(second);
});

test('nothing changed records nothing; the stack is bounded', () => {
  const { state, board, a, h } = setup();
  assert.equal(h.record(state, { label: 'noop' }), null);
  const small = H.createHistory(3);
  small.sync(state);
  for (let i = 0; i < 5; i++) {
    D.updateCard(board, a.id, { color: D.COLORS[i + 1] }, NOW);
    small.record(state, { label: `c${i}` });
  }
  assert.equal(small.size(), 3);
  assert.equal(h.undo(D.createDefaultState()), null, 'empty history undoes nothing');
});

test('archive and restore are undoable like any other step', () => {
  const { state, board, done, lane, a, h } = setup();
  D.moveCard(board, a.id, done.id, lane, 0, NOW);
  h.sync(state);
  D.archiveCard(state, board, a.id, NOW);
  h.record(state, { label: 'archive' });
  assert.equal(board.archive.length, 1);
  h.undo(state);
  assert.equal(board.archive.length, 0);
  assert.ok(board.cards.some((c) => c.id === a.id));
});

test('a toast can undo its own step even after later steps', () => {
  const { state, board, todo, a, b, h } = setup();
  D.deleteCard(state, board, a.id);
  const del = h.record(state, { label: 'delete' });
  D.updateCard(board, b.id, { color: 'red' }, NOW);
  h.record(state, { label: 'colour' });
  assert.equal(h.undo(state, del), del);
  assert.deepEqual(titles(board, todo.id).sort(), ['A', 'B']);
  assert.equal(board.cards.find((c) => c.id === b.id).color, 'red', 'the later step stays');
  assert.equal(h.undo(state, del), null, 'only once');
  assert.equal(h.size(), 1);
});
