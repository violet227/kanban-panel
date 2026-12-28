// Regenerates the README screenshots (docs/images/<lang>/*.webp) and docs/images/icon.png.
// For each language it writes a demo board into a temporary profile, launches the app at 1.8× scale
// and lets scripts/screenshots.electron.js drive it. Usage: `npm run screenshots`.
// The window shows on screen for a few seconds per language; only the app's own window is captured.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const D = require('../renderer/domain.js');
const { iconPng } = require('../main/icon');

const root = path.join(__dirname, '..');
const SHOTS = ['strip', 'board', 'detail', 'archive', 'poster', 'dark'];
const MIN = 60000;

// [lane, column, card]; column 3 is the done column. due / done are days from today.
const DEMO = {
  zh: {
    board: '我的看板',
    columns: ['待办', '今天要做', '进行中', '完成'],
    lanes: ['工作', '学习', '生活'],
    cards: [
      [0, 0, { title: '整理 Q1 OKR 草稿', color: 'blue', due: 4, subs: [['列出目标', true], ['和团队对齐'], ['定关键结果']] }],
      [0, 1, { title: '回复客户的需求邮件', color: 'orange', due: 0 }],
      [0, 2, { title: '重构导出图片模块', color: 'purple', log: 95, subs: [['拆分渲染函数', true], ['补单元测试', true], ['处理超大看板'], ['更新文档']] }],
      [0, 2, { title: '评审：登录页改版', color: 'red', due: -2 }],
      [0, 3, { title: '写周报', color: 'green', weekly: true, log: 30 }],
      [0, 3, { title: '合并 v0.9 发布分支', color: 'gray', done: -1 }],
      [1, 0, { title: '读《重构》第 3 章', color: 'yellow' }],
      [1, 1, {
        title: '英语跟读 15 分钟', color: 'cyan', due: 0, daily: true, timer: true, log: 50,
        desc: '材料：一段 TED 演讲，每句跟读 3 遍。',
        subs: [['精听一遍', true], ['逐句跟读', true], ['录音对比'], ['记 5 个生词']],
      }],
      [1, 2, { title: 'TypeScript 类型练习', color: 'blue', log: 40, subs: [['泛型', true], ['条件类型', true], ['模板字面量类型']] }],
      [1, 3, { title: '看完 CSS Grid 教程', color: 'green', done: -2 }],
      [2, 0, { title: '预约年度体检', due: 2 }],
      [2, 1, { title: '健身：练背 40 分钟', color: 'red' }],
      [2, 3, { title: '交水电费', color: 'yellow', done: 0 }],
    ],
    archive: [
      { title: '写周报', color: 'green', done: -10 },
      { title: '修复深色模式下的对比度', color: 'purple', done: -9 },
      { title: '季度复盘会议纪要', color: 'blue', done: -12 },
      { title: '写周报', color: 'green', done: -17 },
      { title: '更新简历', done: -20 },
    ],
  },
  en: {
    board: 'My board',
    columns: ['To do', 'Today', 'Doing', 'Done'],
    lanes: ['Work', 'Learning', 'Life'],
    cards: [
      [0, 0, { title: 'Draft the Q1 OKRs', color: 'blue', due: 4, subs: [['List the goals', true], ['Align with the team'], ['Set key results']] }],
      [0, 1, { title: "Reply to the client's request", color: 'orange', due: 0 }],
      [0, 2, { title: 'Refactor the image export', color: 'purple', log: 95, subs: [['Split the renderer', true], ['Add unit tests', true], ['Handle huge boards'], ['Update the docs']] }],
      [0, 2, { title: 'Review: new login page', color: 'red', due: -2 }],
      [0, 3, { title: 'Weekly report', color: 'green', weekly: true, log: 30 }],
      [0, 3, { title: 'Merge the v0.9 release branch', color: 'gray', done: -1 }],
      [1, 0, { title: 'Read "Refactoring", ch. 3', color: 'yellow' }],
      [1, 1, {
        title: 'Shadowing practice, 15 min', color: 'cyan', due: 0, daily: true, timer: true, log: 50,
        desc: 'A TED talk clip; shadow each sentence three times.',
        subs: [['Listen once', true], ['Shadow sentence by sentence', true], ['Record and compare'], ['Note 5 new words']],
      }],
      [1, 2, { title: 'TypeScript type exercises', color: 'blue', log: 40, subs: [['Generics', true], ['Conditional types', true], ['Template literal types']] }],
      [1, 3, { title: 'Finish the CSS Grid course', color: 'green', done: -2 }],
      [2, 0, { title: 'Book the annual check-up', due: 2 }],
      [2, 1, { title: 'Gym: back day, 40 min', color: 'red' }],
      [2, 3, { title: 'Pay the utility bills', color: 'yellow', done: 0 }],
    ],
    archive: [
      { title: 'Weekly report', color: 'green', done: -10 },
      { title: 'Fix contrast in dark mode', color: 'purple', done: -9 },
      { title: 'Quarterly review notes', color: 'blue', done: -12 },
      { title: 'Weekly report', color: 'green', done: -17 },
      { title: 'Update my CV', done: -20 },
    ],
  },
};

function demoState(lang, now) {
  const demo = DEMO[lang];
  const today = D.localDate(now);
  const at = (days, hour) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d.getTime();
  };
  const sinceFriday = (D.isoWeekday(today) - 5 + 7) % 7; // the weekly report was done on the latest Friday

  const state = D.createDefaultState({ board: demo.board, lane: demo.lanes[0], columns: demo.columns }, lang);
  const board = state.boards[0];
  const lanes = [board.swimlanes[0], ...demo.lanes.slice(1).map((n) => D.addSwimlane(board, n))];
  board.columns[2].wipLimit = 3;

  function make(lane, col, spec, created) {
    const card = D.addCard(board, {
      title: spec.title, color: spec.color, description: spec.desc,
      dueDate: spec.due === undefined ? null : D.addDays(today, spec.due),
      subtasks: (spec.subs || []).map(([text]) => text),
      columnId: board.columns[col].id, swimlaneId: lanes[lane].id,
    }, created);
    (spec.subs || []).forEach(([, done], i) => { card.subtasks[i].done = !!done; });
    for (let left = spec.log || 0, day = -1; left > 0; day--) { // pomodoros on earlier days
      const mins = Math.min(25, left);
      card.timeLog.push({ start: at(day, 10), end: at(day, 10) + mins * MIN, kind: 'pomodoro' });
      left -= mins;
    }
    return card;
  }

  demo.cards.forEach(([lane, col, spec], i) => {
    const doneDay = spec.weekly ? -sinceFriday : spec.done;
    const card = make(lane, col, { ...spec, due: spec.weekly ? -sinceFriday : spec.due }, at(Math.min(doneDay || 0, 0) - 3, 9) + i * MIN);
    if (col === 3) card.completedAt = at(doneDay || 0, 17);
    if (spec.daily) D.setRepeat(board, card.id, { freq: 'daily' }, now);
    if (spec.weekly) D.setRepeat(board, card.id, { freq: 'weekly', days: [5] }, now);
    if (spec.timer) {
      state.timer = { cardId: card.id, kind: 'pomodoro', phase: 'work', phaseStartedAt: now - 6.5 * MIN, phaseEndsAt: now + 18.5 * MIN, completed: 1 };
    }
  });
  const done = board.columns[3];
  for (const spec of demo.archive) {
    const card = make(0, 3, spec, at(spec.done - 2, 9));
    card.completedAt = at(spec.done, 17);
    D.archiveCard(state, board, card.id, at(spec.done + 7, 9));
  }
  board.archive.sort((a, b) => b.archivedAt - a.archivedAt);
  D.renumberAll(board);
  if (!done.done) throw new Error('demo: the last column should be the done column');
  return state;
}

const electron = require('electron');
let failed = false;
for (const lang of Object.keys(DEMO)) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-shots-'));
  const out = path.join(root, 'docs', 'images', lang);
  fs.mkdirSync(path.join(profile, 'workspace'), { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(profile, 'workspace', 'board.json'), JSON.stringify(demoState(lang, Date.now())));
  for (const n of fs.readdirSync(out)) fs.rmSync(path.join(out, n), { force: true });

  const env = { ...process.env, KANBAN_USER_DATA: profile, KANBAN_SMOKE: path.join(__dirname, 'screenshots.electron.js'), KANBAN_SHOTS_DIR: out };
  delete env.ELECTRON_RUN_AS_NODE; // must be absent, not empty (see scripts/test-all.js)
  spawnSync(electron, ['--force-device-scale-factor=1.8', '.'], { cwd: root, env, stdio: 'inherit', timeout: 120000 });
  fs.rmSync(profile, { recursive: true, force: true });

  const error = path.join(out, 'error.txt');
  const missing = SHOTS.filter((n) => !fs.existsSync(path.join(out, `${n}.webp`)));
  if (fs.existsSync(error)) console.error(`${lang}: ${fs.readFileSync(error, 'utf8')}`);
  if (missing.length || fs.existsSync(error)) failed = true;
  console.log(`${lang}: ${missing.length ? `missing ${missing.join(', ')}` : SHOTS.join(', ')}`);
}
fs.writeFileSync(path.join(root, 'docs', 'images', 'icon.png'), iconPng(256));
process.exit(failed ? 1 : 0);
