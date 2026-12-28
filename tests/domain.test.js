const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../renderer/domain.js');

const NOW = new Date(2026, 11, 18, 10, 0, 0).getTime(); // 2026-12-18 10:00 local
const MIN = 60000;

function setup() {
  const state = D.createDefaultState();
  const board = D.activeBoard(state);
  const [todo, today, doing, done] = board.columns;
  const lane = board.swimlanes[0];
  return { state, board, todo, today, doing, done, lane };
}

test('default state has four columns with the last one marked done, and one swimlane', () => {
  const { board, done } = setup();
  assert.deepEqual(board.columns.map((c) => c.name), ['待办', '今天要做', '进行中', '完成']);
  assert.equal(done.done, true);
  assert.equal(board.swimlanes.length, 1);
});

test('addCard appends to the end of its cell', () => {
  const { board, todo, lane } = setup();
  const a = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  const b = D.addCard(board, { title: 'B', columnId: todo.id, swimlaneId: lane.id }, NOW);
  assert.deepEqual(D.cellCards(board, todo.id, lane.id).map((c) => c.id), [a.id, b.id]);
});

test('moveCard reorders within a cell and renumbers both cells', () => {
  const { board, todo, doing, lane } = setup();
  const [a, b, c] = ['A', 'B', 'C'].map((t) => D.addCard(board, { title: t, columnId: todo.id, swimlaneId: lane.id }, NOW));
  D.moveCard(board, c.id, todo.id, lane.id, 0, NOW);
  assert.deepEqual(D.cellCards(board, todo.id, lane.id).map((x) => x.title), ['C', 'A', 'B']);
  D.moveCard(board, a.id, doing.id, lane.id, 5, NOW);
  assert.deepEqual(D.cellCards(board, todo.id, lane.id).map((x) => [x.title, x.order]), [['C', 0], ['B', 1]]);
  assert.deepEqual(D.cellCards(board, doing.id, lane.id).map((x) => [x.title, x.order]), [['A', 0]]);
  assert.equal(b.order, 1);
});

test('moving into and out of a done column sets and clears completedAt', () => {
  const { board, todo, done, lane } = setup();
  const card = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  D.moveCard(board, card.id, done.id, lane.id, 0, NOW + 1000);
  assert.equal(card.completedAt, NOW + 1000);
  D.moveCard(board, card.id, todo.id, lane.id, 0, NOW + 2000);
  assert.equal(card.completedAt, null);
});

test('moveCard across swimlanes', () => {
  const { board, todo, lane } = setup();
  const lane2 = D.addSwimlane(board, '项目 B');
  const card = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  assert.equal(D.moveCard(board, card.id, todo.id, lane2.id, 0, NOW), true);
  assert.equal(card.swimlaneId, lane2.id);
});

test('deleteColumn refuses a column with cards and the last column', () => {
  const { board, todo, today, lane } = setup();
  D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  assert.equal(D.deleteColumn(board, todo.id), false);
  assert.equal(D.deleteColumn(board, today.id), true);
});

test('addColumn inserts before the done column', () => {
  const { board } = setup();
  D.addColumn(board, '评审中');
  assert.deepEqual(board.columns.map((c) => c.name), ['待办', '今天要做', '进行中', '评审中', '完成']);
});

test('deleteSwimlane moves its cards to the end of the first lane', () => {
  const { board, todo, lane } = setup();
  const lane2 = D.addSwimlane(board, 'B');
  D.addCard(board, { title: 'keep', columnId: todo.id, swimlaneId: lane.id }, NOW);
  const moved = D.addCard(board, { title: 'moved', columnId: todo.id, swimlaneId: lane2.id }, NOW);
  assert.equal(D.deleteSwimlane(board, lane2.id, NOW), true);
  assert.deepEqual(D.cellCards(board, todo.id, lane.id).map((c) => c.title), ['keep', 'moved']);
  assert.equal(moved.order, 1);
  assert.equal(D.deleteSwimlane(board, lane.id, NOW), false, 'last lane cannot be deleted');
});

test('wipExceeded only when over a positive limit', () => {
  const { board, doing, lane } = setup();
  D.updateColumn(board, doing.id, { wipLimit: 1 }, NOW);
  D.addCard(board, { title: 'A', columnId: doing.id, swimlaneId: lane.id }, NOW);
  assert.equal(D.wipExceeded(board, doing), false);
  D.addCard(board, { title: 'B', columnId: doing.id, swimlaneId: lane.id }, NOW);
  assert.equal(D.wipExceeded(board, doing), true);
});

test('boards: add switches to the new board, the last board cannot be deleted', () => {
  const { state } = setup();
  const second = D.addBoard(state, '个人');
  assert.equal(state.activeBoardId, second.id);
  assert.equal(D.deleteBoard(state, second.id), true);
  assert.equal(D.deleteBoard(state, state.boards[0].id), false);
});

test('parseDueDate accepts dates, ISO strings and timestamps, rejects invalid days', () => {
  assert.equal(D.parseDueDate('2026-12-20'), '2026-12-20');
  assert.equal(D.parseDueDate('2026-02-30'), null);
  assert.equal(D.parseDueDate(new Date(2026, 11, 21, 15).toISOString()), '2026-12-21');
  assert.equal(D.parseDueDate(NOW), '2026-12-18');
  assert.equal(D.parseDueDate('next week'), null);
});

test('dueStatus: overdue, today, soon, ignored in done columns', () => {
  const card = { dueDate: '2026-12-17' };
  assert.equal(D.dueStatus(card, NOW, false), 'overdue');
  assert.equal(D.dueStatus({ dueDate: '2026-12-18' }, NOW, false), 'today');
  assert.equal(D.dueStatus({ dueDate: '2026-12-20' }, NOW, false), 'soon');
  assert.equal(D.dueStatus({ dueDate: '2026-12-30' }, NOW, false), null);
  assert.equal(D.dueStatus(card, NOW, true), null);
});

test('matchesFilter searches title, description and subtasks; filters color and due', () => {
  const { board, todo, lane } = setup();
  const card = D.addCard(board, { title: 'Fix boot hang', description: 'kernel panic', columnId: todo.id, swimlaneId: lane.id, color: 'red', dueDate: '2026-12-17', subtasks: ['collect ramdump'] }, NOW);
  assert.equal(D.matchesFilter(card, { query: 'boot' }, NOW, false), true);
  assert.equal(D.matchesFilter(card, { query: 'ramdump' }, NOW, false), true);
  assert.equal(D.matchesFilter(card, { query: 'boot wifi' }, NOW, false), false);
  assert.equal(D.matchesFilter(card, { color: 'blue' }, NOW, false), false);
  assert.equal(D.matchesFilter(card, { due: 'overdue' }, NOW, false), true);
  assert.equal(D.matchesFilter(card, { due: 'none' }, NOW, false), false);
});

test('pomodoro: work phase is logged, break is not, then waits in ready', () => {
  const { state, board, todo, lane } = setup();
  const card = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  D.startTimer(state, card.id, 'pomodoro', NOW);
  assert.equal(D.timerDisplayMs(state.timer, NOW + 5 * MIN), 20 * MIN);
  // machine slept through both the work phase and the break
  const events = D.advanceTimer(state, NOW + 120 * MIN);
  assert.deepEqual(events.map((e) => e.type), ['work-done', 'break-done']);
  assert.equal(card.timeLog.length, 1);
  assert.equal(card.timeLog[0].end - card.timeLog[0].start, 25 * MIN, 'only the 25-minute work phase counts');
  assert.equal(state.timer.phase, 'ready');
  D.startNextPomodoro(state, NOW + 130 * MIN);
  assert.equal(state.timer.phase, 'work');
});

test('every fourth pomodoro is followed by a long break', () => {
  const { state, board, todo, lane } = setup();
  const card = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  D.startTimer(state, card.id, 'pomodoro', NOW);
  const breaks = [];
  let t = NOW;
  for (let i = 0; i < 4; i++) {
    t = state.timer.phaseEndsAt;
    breaks.push(D.advanceTimer(state, t)[0].breakPhase);
    t = state.timer.phaseEndsAt;
    D.advanceTimer(state, t);
    D.startNextPomodoro(state, t);
  }
  assert.deepEqual(breaks, ['short', 'short', 'short', 'long']);
});

test('stopping mid-work logs the partial segment; stopwatch logs elapsed; tiny segments are dropped', () => {
  const { state, board, todo, lane } = setup();
  const card = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  D.startTimer(state, card.id, 'pomodoro', NOW);
  D.stopTimer(state, NOW + 10 * MIN);
  assert.equal(D.trackedMs(card, null, NOW), 10 * MIN);
  D.startTimer(state, card.id, 'stopwatch', NOW + 20 * MIN);
  assert.equal(D.trackedMs(card, state.timer, NOW + 23 * MIN), 13 * MIN, 'running segment counts live');
  D.stopTimer(state, NOW + 23 * MIN);
  assert.equal(card.timeLog.length, 2);
  D.startTimer(state, card.id, 'stopwatch', NOW + 30 * MIN);
  D.stopTimer(state, NOW + 30 * MIN + 500);
  assert.equal(card.timeLog.length, 2);
});

test('starting a timer on another card stops and logs the first one', () => {
  const { state, board, todo, lane } = setup();
  const a = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  const b = D.addCard(board, { title: 'B', columnId: todo.id, swimlaneId: lane.id }, NOW);
  D.startTimer(state, a.id, 'stopwatch', NOW);
  D.startTimer(state, b.id, 'stopwatch', NOW + 5 * MIN);
  assert.equal(a.timeLog.length, 1);
  assert.equal(state.timer.cardId, b.id);
});

test('deleting the timed card clears the timer', () => {
  const { state, board, todo, lane } = setup();
  const a = D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  D.startTimer(state, a.id, 'stopwatch', NOW);
  D.deleteCard(state, board, a.id);
  assert.equal(state.timer, null);
});

test('mergeInboxImport appends, matches names, warns and reports', () => {
  const { state, board, doing } = setup();
  const report = D.mergeInboxImport(state, {
    cards: [
      { title: 'Review patch', column: ' 进行中 ', color: 'red', due: '2026-12-20', subtasks: ['read', 'test'] },
      { title: 'Unknown column', column: 'nope', color: 'pink' },
      { title: '' },
      { title: 'Fixed id', id: 'agent:1' },
    ],
  }, { fileHash: 'abcdef1234567890', now: NOW });
  assert.equal(report.status, 'partial');
  assert.equal(report.imported.length, 3);
  assert.deepEqual(report.skipped, [{ index: 2, reason: '缺少 title' }]);
  assert.equal(report.warnings.length, 2);
  const first = board.cards.find((c) => c.title === 'Review patch');
  assert.equal(first.columnId, doing.id);
  assert.equal(first.id, 'inbox-abcdef123456-0');
  assert.equal(first.subtasks.length, 2);
  assert.ok(board.cards.some((c) => c.id === 'agent:1'));
});

test('mergeInboxImport is idempotent for the same file and rejects bad shapes', () => {
  const { state } = setup();
  const payload = [{ title: 'Once' }];
  D.mergeInboxImport(state, payload, { fileHash: 'ff00', now: NOW });
  const again = D.mergeInboxImport(state, payload, { fileHash: 'ff00', now: NOW });
  assert.equal(again.status, 'none');
  assert.equal(D.activeBoard(state).cards.length, 1);
  assert.equal(D.mergeInboxImport(state, { title: 'x' }, { now: NOW }).status, 'rejected');
  assert.equal(D.mergeInboxImport(state, [{ title: 'bad id', id: 'has space' }], { now: NOW }).skipped.length, 1);
});

test('mergeInboxImport targets another board by name', () => {
  const { state } = setup();
  const personal = D.addBoard(state, '个人');
  state.activeBoardId = state.boards[0].id;
  D.mergeInboxImport(state, [{ title: 'Gym', board: '个人' }], { fileHash: 'aa', now: NOW });
  assert.equal(personal.cards.length, 1);
});

test('normalizeState repairs junk and keeps valid data', () => {
  assert.equal(D.normalizeState(null).boards.length, 1);
  const { state, board, todo, lane } = setup();
  D.addCard(board, { title: 'A', columnId: todo.id, swimlaneId: lane.id }, NOW);
  board.cards.push({ id: 'broken', columnId: 'missing' });
  const fixed = D.normalizeState(JSON.parse(JSON.stringify(state)));
  const fb = D.activeBoard(fixed);
  assert.equal(fb.cards.length, 2);
  assert.equal(fb.cards.find((c) => c.id === 'broken').columnId, fb.columns[0].id);
  assert.equal(fixed.settings.pomodoro.work, 25);
});

test('theme setting defaults to light, keeps valid values and repairs junk', () => {
  assert.equal(D.createDefaultState().settings.theme, 'light');
  const { state } = setup();
  const withTheme = (theme) => D.normalizeState({ ...JSON.parse(JSON.stringify(state)), settings: { theme } }).settings.theme;
  assert.equal(withTheme('light'), 'light');
  assert.equal(withTheme('system'), 'system');
  assert.equal(withTheme('dark'), 'dark');
  assert.equal(withTheme('neon'), 'light');
  assert.equal(withTheme(undefined), 'light');
});

test('formatDuration shows seconds under a minute, then minutes and hours', () => {
  assert.equal(D.formatDuration(0), '0分');
  assert.equal(D.formatDuration(1600), '2秒');
  assert.equal(D.formatDuration(25 * MIN), '25分');
  assert.equal(D.formatDuration(90 * MIN), '1时30分');
  assert.equal(D.formatDuration(120 * MIN), '2时');
  assert.equal(D.formatDuration(0, 'en'), '0m');
  assert.equal(D.formatDuration(1600, 'en'), '2s');
  assert.equal(D.formatDuration(90 * MIN, 'en'), '1h 30m');
  assert.equal(D.formatDuration(120 * MIN, 'en'), '2h');
});

test('language setting and default names for new boards', () => {
  assert.equal(D.createDefaultState().settings.language, 'zh');
  const { state } = setup();
  const withLang = (language) => D.normalizeState({ ...JSON.parse(JSON.stringify(state)), settings: { language } }).settings.language;
  assert.equal(withLang('en'), 'en');
  assert.equal(withLang('de'), 'zh');
  const b = D.addBoard(state, 'Work', { board: 'My board', lane: 'Default', columns: ['To do', 'Today', 'Doing', 'Done'] });
  assert.deepEqual(b.columns.map((c) => c.name), ['To do', 'Today', 'Doing', 'Done']);
  assert.deepEqual(b.columns.map((c) => c.done), [false, false, false, true]);
  assert.equal(b.swimlanes[0].name, 'Default');
  assert.deepEqual(D.addBoard(state, 'Zh').columns.map((c) => c.name), ['待办', '今天要做', '进行中', '完成']);
});
