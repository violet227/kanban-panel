const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../renderer/domain.js');

const DAY = 86400000;
// Local noon, so day arithmetic never crosses midnight whatever the test machine's zone.
const at = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };

function setup() {
  const state = D.createDefaultState();
  const board = D.activeBoard(state);
  const [todo, today, doing, done] = board.columns;
  return { state, board, todo, today, doing, done, lane: board.swimlanes[0].id };
}

test('done cards are archived after settings.archiveDays, not before; 0 turns it off', () => {
  const { state, board, todo, done, lane } = setup();
  const now = at('2026-12-23');
  const old = D.addCard(board, { title: 'old', columnId: done.id, swimlaneId: lane }, now - 8 * DAY);
  const fresh = D.addCard(board, { title: 'fresh', columnId: done.id, swimlaneId: lane }, now - 2 * DAY);
  D.addCard(board, { title: 'open', columnId: todo.id, swimlaneId: lane }, now - 30 * DAY);
  assert.equal(state.settings.archiveDays, 7);
  const moved = D.autoArchive(state, now);
  assert.deepEqual(moved.map((m) => m.card.title), ['old']);
  assert.deepEqual(board.cards.map((c) => c.title).sort(), ['fresh', 'open']);
  assert.ok(board.archive[0].archivedAt === now && board.archive[0].id === old.id);
  state.settings.archiveDays = 0;
  assert.equal(D.autoArchive(state, now + 30 * DAY).length, 0);
  assert.ok(fresh);
});

test('a card being timed is not archived; archiving by hand stops and logs its timer', () => {
  const { state, board, done, todo, lane } = setup();
  const now = at('2026-12-23');
  const c = D.addCard(board, { title: 'timed', columnId: done.id, swimlaneId: lane }, now - 10 * DAY);
  D.startTimer(state, c.id, 'stopwatch', now - 60000);
  assert.equal(D.autoArchive(state, now).length, 0);
  const open = D.addCard(board, { title: 'abandoned', columnId: todo.id, swimlaneId: lane }, now);
  D.startTimer(state, open.id, 'stopwatch', now - 120000);
  D.archiveCard(state, board, open.id, now);
  assert.equal(state.timer, null);
  assert.equal(board.archive[0].timeLog.length, 1);
});

test('restore puts a card back at the top of its cell and restarts its archive clock', () => {
  const { state, board, done, lane } = setup();
  const now = at('2026-12-23');
  const a = D.addCard(board, { title: 'a', columnId: done.id, swimlaneId: lane }, now - 20 * DAY);
  D.addCard(board, { title: 'b', columnId: done.id, swimlaneId: lane }, now);
  D.archiveCard(state, board, a.id, now - 10 * DAY);
  const back = D.restoreCard(board, a.id, now);
  assert.equal(back.archivedAt, undefined);
  assert.deepEqual(D.cellCards(board, done.id, lane).map((c) => c.title), ['a', 'b']);
  assert.ok(back.completedAt < now - 10 * DAY, 'the completion time is kept');
  assert.equal(D.autoArchive(state, now + DAY).length, 0, 'not taken again right away');
  assert.deepEqual(D.autoArchive(state, now + 7 * DAY).map((m) => m.card.title).sort(), ['a', 'b'], 'but after another 7 days (b was done then too)');
});

test('restore falls back when its column or lane was deleted; search and delete work', () => {
  const { state, board, done, lane } = setup();
  const now = at('2026-12-23');
  const lane2 = D.addSwimlane(board, 'L2');
  const x = D.addCard(board, { title: '周报 第 51 周', description: 'gerrit 7283017', columnId: done.id, swimlaneId: lane2.id }, now);
  D.addCard(board, { title: '英语跟读', columnId: done.id, swimlaneId: lane }, now);
  D.archiveColumn(state, board, done.id, now);
  assert.equal(board.archive.length, 2);
  assert.deepEqual(D.searchArchive(board, '7283017').map((c) => c.id), [x.id]);
  assert.equal(D.searchArchive(board, '').length, 2);
  D.deleteSwimlane(board, lane2.id, now);
  const back = D.restoreCard(board, x.id, now);
  assert.equal(back.swimlaneId, lane);
  assert.ok(D.deleteArchived(board, board.archive[0].id));
  assert.equal(board.archive.length, 0);
});

test('archive survives normalisation; inbox ids already archived are not imported again', () => {
  const { state, board, done, lane } = setup();
  const now = at('2026-12-23');
  D.mergeInboxImport(state, [{ id: 'job-1', title: 'From script', column: done.name }], { now });
  D.archiveCard(state, board, 'job-1', now);
  const again = D.normalizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(D.activeBoard(again).archive.length, 1);
  assert.equal(D.activeBoard(again).archive[0].archivedAt, now);
  const report = D.mergeInboxImport(again, [{ id: 'job-1', title: 'From script' }], { now });
  assert.equal(report.imported.length, 0);
  assert.ok(lane);
});

test('occurrence rules: daily, weekdays, weekly, monthly (short months)', () => {
  // 2026-12-25 is a Friday
  assert.equal(D.isoWeekday('2026-12-25'), 5);
  assert.equal(D.isoWeekday('2026-12-27'), 7);
  assert.ok(D.occursOn({ freq: 'daily' }, '2026-12-27'));
  assert.ok(!D.occursOn({ freq: 'weekdays' }, '2026-12-26'));
  assert.ok(D.occursOn({ freq: 'weekdays' }, '2026-12-28'));
  assert.equal(D.nextOccurrence({ freq: 'weekly', days: [5] }, '2026-12-23'), '2026-12-25');
  assert.equal(D.nextOccurrence({ freq: 'weekly', days: [1, 3] }, '2026-12-24'), '2026-12-28');
  assert.equal(D.nextOccurrence({ freq: 'monthly', monthDay: 31 }, '2027-02-01'), '2027-02-28');
  assert.equal(D.nextOccurrence({ freq: 'monthly', monthDay: 15 }, '2026-12-16'), '2027-01-15');
  assert.equal(D.latestOccurrence({ freq: 'weekly', days: [5] }, '2026-12-20', '2026-12-29'), '2026-12-25');
  assert.equal(D.latestOccurrence({ freq: 'weekly', days: [5] }, '2026-12-25', '2026-12-29'), null);
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
});

test('a weekly card repeats on its day, as a fresh copy due that day', () => {
  const { state, board, today, done, lane } = setup();
  const wed = at('2026-12-23');
  const card = D.addCard(board, { title: '写周报', columnId: today.id, swimlaneId: lane, color: 'green', subtasks: ['汇总', '发送'] }, wed);
  const rule = D.setRepeat(board, card.id, { freq: 'weekly', days: [5] }, wed);
  assert.equal(card.dueDate, '2026-12-25', 'no due date yet: it gets the next Friday');
  assert.equal(card.recurringId, rule.id);
  assert.equal(rule.lastRun, '2026-12-25');
  assert.equal(D.runRecurring(state, at('2026-12-25')).length, 0, 'this Friday is covered by the card itself');
  // done this week; nothing until next Friday
  card.subtasks[0].done = true;
  D.moveCard(board, card.id, done.id, lane, 0, at('2026-12-25'));
  assert.equal(D.runRecurring(state, at('2026-12-31')).length, 0);
  const made = D.runRecurring(state, at('2027-01-01'));
  assert.equal(made.length, 1);
  const next = made[0].card;
  assert.equal(next.title, '写周报');
  assert.equal(next.color, 'green');
  assert.equal(next.columnId, today.id);
  assert.equal(next.dueDate, '2027-01-01');
  assert.deepEqual(next.subtasks.map((s) => [s.text, s.done]), [['汇总', false], ['发送', false]]);
  assert.equal(next.recurringId, rule.id);
  assert.equal(D.runRecurring(state, at('2027-01-01') + 3600000).length, 0, 'once per day');
});

test('an open card is not piled on; a missed stretch makes one card for the latest day', () => {
  const { state, board, todo, done, lane } = setup();
  const mon = at('2026-12-21');
  const card = D.addCard(board, { title: '英语跟读', columnId: todo.id, swimlaneId: lane }, mon);
  D.setRepeat(board, card.id, { freq: 'daily' }, mon);
  assert.equal(card.dueDate, '2026-12-21');
  assert.equal(D.runRecurring(state, at('2026-12-22')).length, 0, 'yesterday\'s is still open');
  D.moveCard(board, card.id, done.id, lane, 0, at('2026-12-22'));
  // the app was off for days: one card, for today
  const made = D.runRecurring(state, at('2026-12-26'));
  assert.equal(made.length, 1);
  assert.equal(made[0].card.dueDate, '2026-12-26');
  assert.equal(board.cards.filter((c) => c.title === '英语跟读').length, 2);
});

test('repeat set on a done card starts with the next day; the copy follows the last card; stop keeps cards', () => {
  const { state, board, done, lane } = setup();
  const wed = at('2026-12-23');
  const card = D.addCard(board, { title: '周报', columnId: done.id, swimlaneId: lane }, wed);
  const rule = D.setRepeat(board, card.id, { freq: 'weekly', days: [3, 5] }, wed);
  assert.equal(rule.lastRun, '2026-12-23');
  assert.equal(rule.columnId, board.columns[0].id, 'new copies go to a work column');
  D.updateCard(board, card.id, { title: '周报（新模板）' }, wed);
  const made = D.runRecurring(state, at('2026-12-25'));
  assert.equal(made[0].card.title, '周报（新模板）');
  // the last card was archived meanwhile: the copy still comes from it
  D.moveCard(board, made[0].card.id, done.id, lane, 0, at('2026-12-25'));
  D.archiveCard(state, board, made[0].card.id, at('2026-12-26'));
  assert.equal(D.runRecurring(state, at('2026-12-30'))[0].card.title, '周报（新模板）');
  D.setRepeat(board, card.id, null, at('2026-12-30'));
  assert.equal(board.recurring.length, 0);
  assert.ok(board.cards.every((c) => c.recurringId === null));
  assert.ok(board.cards.length >= 2);
});

test('rules survive normalisation and bad ones are dropped', () => {
  const { state, board, todo, lane } = setup();
  const now = at('2026-12-23');
  const card = D.addCard(board, { title: 'm', columnId: todo.id, swimlaneId: lane }, now);
  D.setRepeat(board, card.id, { freq: 'monthly', monthDay: 40 }, now);
  const raw = JSON.parse(JSON.stringify(state));
  raw.boards[0].recurring.push({ id: 'bad', freq: 'hourly' }, { nope: true });
  const again = D.activeBoard(D.normalizeState(raw));
  assert.equal(again.recurring.length, 1);
  assert.equal(again.recurring[0].monthDay, 1, 'an impossible day falls back to the 1st');
  assert.equal(again.cards[0].recurringId, again.recurring[0].id);
  assert.equal(D.normalizeState(raw).settings.archiveDays, 7);
});
