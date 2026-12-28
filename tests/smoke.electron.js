// Smoke test driver, loaded by main.js when KANBAN_SMOKE points at this file (see
// scripts/test-all.js). Drives the real window with real input events and writes its results to
// KANBAN_SMOKE_OUT. Phase "first" exercises the app; phase "restart" checks what was saved.
const fs = require('fs');
const path = require('path');

module.exports = async function smoke({ app, getWindow, inboxDir, boundsFor, renderBoardImage, trayLabels }) {
  const results = [];
  const shotsDir = path.join(__dirname, '_shots');
  const phase = process.env.KANBAN_SMOKE_PHASE || 'first';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = () => getWindow();
  const js = (code) => win().webContents.executeJavaScript(code, true);
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  // Fractional Windows scaling (125 %, 150 %) rounds DIP sizes through physical pixels: ±1 px.
  const same = (a, b) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 1);
  async function waitFor(fn, ms = 5000, step = 100) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      try { if (await fn()) return true; } catch (e) { /* not yet */ }
      await sleep(step);
    }
    return false;
  }
  async function shot(name) {
    fs.mkdirSync(shotsDir, { recursive: true });
    const image = await win().webContents.capturePage();
    fs.writeFileSync(path.join(shotsDir, `${name}.png`), image.toPNG());
  }
  async function exportShot(name) {
    const png = await renderBoardImage(await js('KanbanApp.exportPayload()'));
    fs.mkdirSync(shotsDir, { recursive: true });
    fs.writeFileSync(path.join(shotsDir, `${name}.png`), png);
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  }
  async function center(selector) {
    return js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  }
  function mouse(type, x, y) {
    win().webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
  }
  async function click(at) {
    win().webContents.sendInputEvent({ type: 'mouseMove', x: at.x, y: at.y });
    await sleep(40);
    mouse('mouseDown', at.x, at.y);
    await sleep(40);
    mouse('mouseUp', at.x, at.y);
  }
  function key(keyCode, modifiers = []) {
    win().webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    win().webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  }
  async function drag(from, to) {
    mouse('mouseDown', from.x, from.y);
    for (let i = 1; i <= 12; i++) {
      mouse('mouseMove', Math.round(from.x + ((to.x - from.x) * i) / 12), Math.round(from.y + ((to.y - from.y) * i) / 12));
      await sleep(25);
    }
    await sleep(80);
    mouse('mouseUp', to.x, to.y);
    await sleep(200);
  }

  try {
    check('renderer ready', await waitFor(() => js('document.body.dataset.ready === "true"'), 15000));
    if (phase === 'first') check('fresh install starts in light', await js('KanbanApp.getState().settings.theme === "light" && document.documentElement.dataset.theme === "light"'));
    await sleep(300);
    check('collapsed bounds', same(win().getBounds(), boundsFor('collapsed')), JSON.stringify(win().getBounds()));

    if (phase === 'restart') {
      const titles = await js('KanbanDomain.activeBoard(KanbanApp.getState()).cards.map((c) => c.title)');
      check('cards survived restart', titles.includes('Smoke card') && titles.includes('From inbox'), titles.join(', '));
      const moved = await js('(() => { const s = KanbanApp.getState(); const b = KanbanDomain.activeBoard(s); const c = b.cards.find((x) => x.title === "Smoke card"); return KanbanDomain.columnOf(b, c.columnId).name; })()');
      check('dragged column survived restart', moved === '今天要做', moved);
      const log = await js('KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((x) => x.title === "Smoke card").timeLog.length');
      check('time log survived restart', log === 2, log);
      check('dark theme survived restart', await js('KanbanApp.getState().settings.theme === "dark" && document.documentElement.dataset.theme === "dark"'));
      check('repeat rule survived restart', await js('KanbanDomain.activeBoard(KanbanApp.getState()).recurring.length === 1'));
      check('playful effects survived restart', await js('KanbanApp.getState().settings.fun === true && document.getElementById("strip").classList.contains("fun")'));
      check('english survived restart', await js('KanbanApp.getState().settings.language === "en" && document.documentElement.lang === "en-US" && document.getElementById("add-column").textContent === "+ Column"'));
      check('tray is english after restart', trayLabels().includes('Quit'), trayLabels().join(' | '));
      return;
    }

    // Pin first so a test machine that steals focus cannot collapse the panel mid-test.
    await js('document.getElementById("pin-btn").click()');
    await js('KanbanApp.setMode(true)');
    check('expanded', await waitFor(() => js('document.getElementById("app").classList.contains("expanded")')));
    check('expanded bounds', same(win().getBounds(), boundsFor('expanded')), JSON.stringify(win().getBounds()));
    await sleep(400);
    await shot('expanded-empty');

    // Quick add through the real UI.
    await js('document.querySelector(".cell .quick-add-btn").click()');
    await waitFor(() => js('!!document.querySelector(".quick-add-input")'));
    await js(`(() => { const t = document.querySelector(".quick-add-input"); t.value = "Smoke card"; t.dispatchEvent(new Event("input")); t.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); })()`);
    check('quick add created a card', await waitFor(() => js('[...document.querySelectorAll(".card .card-title")].some((n) => n.textContent === "Smoke card")')));
    check('quick add stays open for the next card', await js('!!document.querySelector(".quick-add-input")'));
    await js('KanbanUI.closeTop()');

    // Drag the card from 待办 to 今天要做 with real mouse events.
    const from = await center('.card[data-card]');
    const to = await center('.cell:nth-of-type(2), .cell[data-col]:not(:first-child)');
    const target = await js('(() => { const cells = document.querySelectorAll(".cell"); const r = cells[1].getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30) }; })()');
    await drag(from, target || to);
    const col = await js('(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); const c = b.cards.find((x) => x.title === "Smoke card"); return KanbanDomain.columnOf(b, c.columnId).name; })()');
    check('drag moved the card', col === '今天要做', col);

    // Click opens the drawer; colour + stopwatch.
    const cardPos = await center('.card[data-card]');
    mouse('mouseDown', cardPos.x, cardPos.y);
    mouse('mouseUp', cardPos.x, cardPos.y);
    check('click opens detail', await waitFor(() => js('!document.getElementById("drawer").hidden')));
    await js('document.querySelector(\'.swatch[data-color="blue"]\').click()');
    await js('[...document.querySelectorAll("#drawer .btn")].find((b) => b.textContent.includes("秒表")).click()');
    check('timer chip visible', await waitFor(() => js('!document.getElementById("timer-chip").hidden')));
    await sleep(1600);
    await shot('expanded-detail-timer');
    await js('[...document.querySelectorAll("#drawer .btn")].find((b) => b.textContent.includes("停止")).click()');
    const card = await js('(() => { const c = KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((x) => x.title === "Smoke card"); return { color: c.color, log: c.timeLog.length }; })()');
    check('colour saved', card.color === 'blue', card.color);
    check('stopwatch logged one segment', card.log === 1, card.log);

    // Pomodoro: shorten the work phase so the main-process alarm fires within the test.
    await js(`(() => {
      const s = KanbanApp.getState();
      const id = KanbanDomain.activeBoard(s).cards.find((x) => x.title === 'Smoke card').id;
      KanbanTimer.start(id, 'pomodoro');
      s.timer.phaseStartedAt = Date.now() - 60000;
      s.timer.phaseEndsAt = Date.now() + 1500;
      KanbanTimer.sync();
    })()`);
    const stripText = await js('document.getElementById("strip-text").textContent');
    check('strip shows the pomodoro countdown', /^\d+:\d\d · Smoke card$/.test(stripText), stripText);
    check('a tomato swings on the strip line', await js('!!document.querySelector("#strip.fun #strip-line .strip-charm.swinging")'));
    check('alarm moves work into a break', await waitFor(() => js('KanbanApp.getState().timer && KanbanApp.getState().timer.phase === "short"'), 5000));
    check('the tomato rests on a break', await js('!!document.querySelector("#strip-line .strip-charm:not(.swinging)")'));
    const pomodoroLog = await js('KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((x) => x.title === "Smoke card").timeLog.filter((t) => t.kind === "pomodoro").length');
    check('completed pomodoro is logged', pomodoroLog === 1, pomodoroLog);
    await js('KanbanTimer.stop()');
    check('break is not logged on stop', (await js('KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((x) => x.title === "Smoke card").timeLog.length')) === 2);

    // Inbox import end to end, through the CLI that scripts and AI assistants use.
    const cli = require('child_process').spawnSync(process.env.KANBAN_NODE || 'node', [
      path.join(__dirname, '..', 'scripts', 'add-card.js'), '--inbox', inboxDir, '--title', 'From inbox',
      '--column', '进行中', '--color', 'red', '--due', '2026-12-31', '--subtask', 'a', '--subtask', 'b',
    ], { encoding: 'utf8' });
    check('add-card.js exits cleanly', cli.status === 0, cli.stderr || cli.error);
    check('inbox card appears', await waitFor(() => js('KanbanDomain.activeBoard(KanbanApp.getState()).cards.some((c) => c.title === "From inbox")'), 8000));
    const processed = path.join(inboxDir, 'processed');
    check('inbox file archived with report', await waitFor(() => fs.existsSync(processed) && fs.readdirSync(processed).some((n) => n.endsWith('.report.json')), 4000));
    const reportName = fs.existsSync(processed) ? fs.readdirSync(processed).find((n) => n.endsWith('.report.json')) : null;
    if (reportName) check('inbox report status', JSON.parse(fs.readFileSync(path.join(processed, reportName), 'utf8')).status === 'imported');

    // A populated board with two swimlanes, for the screenshot.
    await js(`(() => {
      const D = KanbanDomain, s = KanbanApp.getState(), b = D.activeBoard(s);
      const lane2 = D.addSwimlane(b, '个人');
      const [todo, today, doing, done] = b.columns;
      const now = Date.now(), day = 86400000;
      D.addCard(b, { title: '整理 boot time 测试结果', columnId: todo.id, swimlaneId: b.swimlanes[0].id, color: 'yellow', dueDate: now + 5 * day }, now);
      D.addCard(b, { title: '修复 DCC 节点配置', columnId: doing.id, swimlaneId: b.swimlanes[0].id, color: 'orange', dueDate: now - day, subtasks: ['改 dts', '改 config', '刷机验证'] }, now);
      D.addCard(b, { title: '写周报', columnId: done.id, swimlaneId: b.swimlanes[0].id, color: 'green' }, now);
      D.addCard(b, { title: '健身：练背', columnId: today.id, swimlaneId: lane2.id, color: 'purple', dueDate: now }, now);
      D.addCard(b, { title: '英语跟读 10 分钟', columnId: todo.id, swimlaneId: lane2.id }, now);
      D.updateColumn(b, doing.id, { wipLimit: 1 }, now);
      KanbanApp.commit();
    })()`);
    await sleep(500);
    await shot('expanded-lanes');

    // Playful effects (on by default): weather on due dates, done cards folded off the line, each
    // line sagging with its load, and a card dropped on the done column stowed with confetti.
    await js('KanbanDetail.close()'); // the drawer covers the done column
    await sleep(1900); // let the lines settle from the cards just added
    check('overdue card is rained on', await js('!!document.querySelector(".card.rainy[data-color=orange] .weather.rain .cloud")'));
    check('card due today sits in the sun', await js('!!document.querySelector(".card.sunny[data-color=purple] .weather.sun")'));
    check('done cards are folded off the line', await js('(() => { const c = document.querySelector(".card[data-color=green]"); return c.classList.contains("folded") && getComputedStyle(c, "::before").display === "none"; })()'));
    const laneIds = await js('KanbanDomain.activeBoard(KanbanApp.getState()).swimlanes.map((l) => l.id)');
    const sagOf = (lane) => js(`KanbanBoard._lineSag(${JSON.stringify(lane)})`);
    const sags = [await sagOf(laneIds[0]), await sagOf(laneIds[1])];
    check('the busier line sags deeper', sags[0] > sags[1] + 1, JSON.stringify(sags));
    check('strip hangs a square per card due', (await js('document.querySelectorAll("#strip-line .strip-sq").length')) === 2);
    const yellow = await center('.card[data-color=yellow]');
    const basket = await js(`(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); const done = b.columns.find((c) => c.done); const r = document.querySelector('.cell[data-col="' + done.id + '"][data-lane=${JSON.stringify(laneIds[0])}]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.bottom - 14) }; })()`);
    await drag(yellow, basket);
    check('dropping on done stows the card', await js('(() => { const c = document.querySelector(".card[data-color=yellow]"); return !!c && c.classList.contains("folded") && c.classList.contains("stow"); })()'));
    check('the line springs back', await js('KanbanBoard._springing()'));
    check('confetti flies', await waitFor(async () => (await js('document.querySelectorAll(".confetti i").length')) >= 20, 1000, 30));
    await shot('done-confetti');
    check('confetti cleans up', await waitFor(() => js('!document.querySelector(".confetti")'), 3000));
    await waitFor(async () => !(await js('KanbanBoard._springing()')), 3000);
    const lighter = await sagOf(laneIds[0]);
    check('the line is lighter without the done card', lighter < sags[0], `${sags[0]} → ${lighter}`);
    check('stow ends folded', await js('(() => { const c = document.querySelector(".card[data-color=yellow]"); return c.classList.contains("folded") && !c.classList.contains("stow"); })()'));

    // The settings switch turns all of it off, and back on.
    const setFun = async (on) => {
      await js('document.getElementById("settings-btn").click()');
      await waitFor(() => js('!!document.querySelector(".dialog input[data-role=fun]")'));
      await js(`(() => { const box = document.querySelector(".dialog input[data-role=fun]"); if (box.checked !== ${on}) box.click(); document.querySelector(".dialog .btn-primary").click(); })()`);
    };
    await setFun(false);
    check('playful effects switch off', await waitFor(() => js('KanbanApp.getState().settings.fun === false && !document.querySelector(".weather, .card.folded, .cell.basket") && !document.getElementById("strip").classList.contains("fun")')));
    await sleep(300);
    await shot('fun-off');
    await setFun(true);
    check('playful effects switch back on', await waitFor(() => js('KanbanApp.getState().settings.fun === true && !!document.querySelector(".weather.rain") && !!document.querySelector(".card.folded")')));

    // Undo: deleting a card asks nothing and the toast offers 撤销; Ctrl+Z / Ctrl+Y undo and redo.
    const hasCard = (title) => js(`KanbanDomain.activeBoard(KanbanApp.getState()).cards.some((c) => c.title === ${JSON.stringify(title)})`);
    const columnOfCard = (title) => js(`(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); const c = b.cards.find((x) => x.title === ${JSON.stringify(title)}); return c ? KanbanDomain.columnOf(b, c.columnId).name : null; })()`);
    await click(await center('.card[data-color=purple]'));
    await waitFor(() => js('!document.getElementById("drawer").hidden'));
    await click(await center('#drawer [data-role=delete-card]'));
    check('delete asks nothing and offers undo', await waitFor(async () => !(await hasCard('健身：练背')) && js('!document.querySelector(".dialog") && document.getElementById("toast").textContent.startsWith("已删除「健身：练背」") && !!document.querySelector("#toast .toast-action")')),
      await js('document.getElementById("toast").textContent'));
    await shot('undo-toast');
    await click(await center('#toast .toast-action'));
    check('the toast undo brings the card back', await waitFor(() => hasCard('健身：练背')));
    const english = await center('.card[data-color=none]');
    const doing2 = await js(`(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); const r = document.querySelector('.cell[data-col="' + b.columns[2].id + '"][data-lane="' + b.swimlanes[1].id + '"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30) }; })()`);
    await drag(english, doing2);
    check('drag before undo', (await columnOfCard('英语跟读 10 分钟')) === '进行中');
    key('Z', ['control']);
    check('ctrl+z undoes the drag', await waitFor(async () => (await columnOfCard('英语跟读 10 分钟')) === '待办'), await columnOfCard('英语跟读 10 分钟'));
    key('Y', ['control']);
    check('ctrl+y redoes it', await waitFor(async () => (await columnOfCard('英语跟读 10 分钟')) === '进行中'));
    key('Z', ['control']);
    await waitFor(async () => (await columnOfCard('英语跟读 10 分钟')) === '待办');
    await js('(() => { const s = document.getElementById("search"); s.focus(); })()');
    await win().webContents.insertText('ab');
    key('Z', ['control']);
    await sleep(200);
    check('ctrl+z in a text field stays text undo', (await columnOfCard('英语跟读 10 分钟')) === '待办' && (await js('document.getElementById("search").value')) !== 'ab');
    await js('(() => { const s = document.getElementById("search"); s.value = ""; s.dispatchEvent(new Event("input")); s.blur(); })()');
    await sleep(200);

    // Archive: a card done 8 days ago leaves the board; the archive view searches and restores it.
    await js('(() => { const c = KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((x) => x.title === "写周报"); c.completedAt = Date.now() - 8 * 86400000; KanbanApp.housekeeping(); })()');
    check('a card done 8 days ago is archived', await js('(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); return !b.cards.some((c) => c.title === "写周报") && b.archive.some((c) => c.title === "写周报"); })()'));
    check('a card done 2 days ago is not', await hasCard('整理 boot time 测试结果'));
    await click(await center('#archive-btn'));
    check('archive view opens', await waitFor(() => js('!!document.querySelector(".dialog-wide [data-role=archive-search]")')));
    await js('document.querySelector(".dialog-wide [data-role=archive-search]").focus()');
    await win().webContents.insertText('周报');
    check('archive search finds it', await waitFor(() => js('(() => { const items = document.querySelectorAll(".dialog-wide .archive-item"); return items.length === 1 && items[0].textContent.includes("写周报"); })()')));
    await sleep(200);
    await shot('archive-view');
    await click(await center('.dialog-wide [data-role=restore]'));
    check('restore puts it back in the done column', await waitFor(async () => (await columnOfCard('写周报')) === '完成' && js('KanbanDomain.activeBoard(KanbanApp.getState()).archive.length === 0')));
    await js('KanbanApp.housekeeping()');
    check('a restored card is not archived again at once', await hasCard('写周报'));
    win().webContents.send('key:escape');
    check('esc closes the archive view', await waitFor(() => js('!document.querySelector(".scrim")')));

    // Repeat: the drawer makes a card repeat; on its next day a fresh copy appears.
    await click(await center('.card[data-color=none]'));
    await waitFor(() => js('!!document.querySelector("#drawer [data-role=repeat]")'));
    await sleep(300); // the drawer slides in: measure after it has arrived
    const setRepeat = (freq) => js(`(() => { const s = document.querySelector("#drawer [data-role=repeat]"); s.value = "${freq}"; s.dispatchEvent(new Event("change")); })()`);
    await setRepeat('weekly');
    check('weekly repeat shows the weekdays', await waitFor(() => js('document.querySelectorAll("#drawer .wd-btn").length === 7 && document.querySelectorAll("#drawer .wd-btn[aria-pressed=true]").length === 1')));
    await click(await center('#drawer .wd-btn[data-day="5"]'));
    await sleep(150);
    const today = await js('KanbanDomain.localDate(Date.now())');
    const todayWd = await js(`KanbanDomain.isoWeekday(${JSON.stringify(today)})`);
    const rule = await js('(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); return b.recurring[0]; })()');
    check('weekday toggles edit the rule', rule && rule.freq === 'weekly' && rule.days.includes(5) && rule.days.includes(todayWd), JSON.stringify(rule && rule.days));
    await setRepeat('daily');
    check('a repeating card gets a due date and a ↻ chip', await waitFor(() => js(`(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); const c = b.cards.find((x) => x.title === "英语跟读 10 分钟"); const node = document.querySelector('.card[data-card="' + c.id + '"]'); return c.dueDate === ${JSON.stringify(today)} && !!c.recurringId && !!node.querySelector(".chip.repeat") && !!document.querySelector("#drawer [data-role=repeat-next]"); })()`)));
    await sleep(200);
    await shot('repeat-drawer');
    // done today; pretend the rule last ran yesterday, as if tomorrow had come
    await js(`(() => {
      const D = KanbanDomain, s = KanbanApp.getState(), b = D.activeBoard(s);
      const c = b.cards.find((x) => x.title === '英语跟读 10 分钟');
      D.moveCard(b, c.id, b.columns[3].id, c.swimlaneId, 0, Date.now());
      b.recurring[0].lastRun = D.addDays(D.localDate(Date.now()), -1);
      KanbanApp.commit();
      KanbanApp.housekeeping();
    })()`);
    check('its day comes: a fresh copy is added', await waitFor(() => js(`(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); const copies = b.cards.filter((x) => x.title === "英语跟读 10 分钟"); const fresh = copies.find((x) => !KanbanDomain.columnOf(b, x.columnId).done); return copies.length === 2 && !!fresh && fresh.dueDate === ${JSON.stringify(today)} && fresh.recurringId === b.recurring[0].id; })()`)));
    check('the copy is announced', (await js('document.getElementById("toast").textContent')).includes('英语跟读'));
    await js('KanbanDetail.close()');
    await js('KanbanApp.openRepeats()');
    check('repeat view lists the rule', await waitFor(() => js('document.querySelectorAll(".dialog-wide [data-rule]").length === 1 && document.querySelector(".dialog-wide [data-rule]").textContent.includes("每天")')));
    await sleep(200);
    await shot('repeat-view');
    win().webContents.send('key:escape');
    await waitFor(() => js('!document.querySelector(".scrim")'));

    await js(`KanbanDetail.open(KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((c) => c.title === "Smoke card").id)`);
    await waitFor(() => js('!document.getElementById("drawer").hidden'));

    // Export: the poster is the whole board at 2x, rendered off screen.
    const firstPoster = await exportShot('export-light-zh');
    check('export renders a 2x poster', firstPoster.width >= 1840 && firstPoster.height >= 800, JSON.stringify(firstPoster));

    // Colour filter: a real click opens the in-page picker; every option carries a colour dot.
    const pickerOpen = () => js('!!document.querySelector("#filter-color:open")');
    await click(await center('#filter-color'));
    check('colour filter picker opens', await waitFor(pickerOpen));
    check('colour options have dots', (await js('document.querySelectorAll("#filter-color option .dot").length')) === 9);
    await sleep(250);
    await shot('filter-color-open');
    await click(await center('#filter-color option[value="purple"]'));
    check('picking a colour filters the board', await waitFor(() => js('(() => { const v = [...document.querySelectorAll(".card:not(.filtered-out)")].filter((n) => n.offsetParent); return v.length > 0 && v.every((n) => n.dataset.color === "purple"); })()')),
      await js('"value=" + document.getElementById("filter-color").value + " open=" + !!document.querySelector("#filter-color:open")'));
    check('chosen colour dot shows on the button', await js('!!document.querySelector("#filter-color selectedcontent .dot[data-color=purple]")'));
    await js('(() => { const s = document.getElementById("filter-color"); s.value = ""; s.dispatchEvent(new Event("change")); })()');
    await click(await center('#filter-color'));
    check('colour filter picker reopens', await waitFor(pickerOpen));
    win().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    win().webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    const pickerClosed = await waitFor(async () => !(await pickerOpen()));
    await sleep(600); // let the main-process Esc relay land too
    const uiState = await js('"drawer=" + (document.getElementById("drawer").hidden ? "hidden" : "open") + " app=" + document.getElementById("app").className');
    check('esc closes only the picker', pickerClosed && uiState === 'drawer=open app=app expanded', uiState);

    // Light theme: the topbar button flips it; settings previews live and Esc undoes the preview.
    await js('document.getElementById("theme-btn").click()');
    check('theme button switches to dark', await waitFor(() => js('document.documentElement.dataset.theme === "dark" && KanbanApp.getState().settings.theme === "dark"')),
      await js('document.documentElement.dataset.theme + " / " + KanbanApp.getState().settings.theme + " / active=" + (document.activeElement && document.activeElement.id) + " / overlay=" + document.getElementById("overlay-layer").children.length'));
    await sleep(300);
    await shot('expanded-lanes-dark');
    await js('document.getElementById("settings-btn").click()');
    check('settings dialog opens', await waitFor(() => js('!!document.querySelector(".dialog select[data-role=theme]")')));
    await js('(() => { const s = document.querySelector(".dialog select[data-role=theme]"); s.value = "light"; s.dispatchEvent(new Event("change")); })()');
    check('settings previews the theme', await js('document.documentElement.dataset.theme === "light"'));
    win().webContents.send('key:escape');
    check('cancelling settings restores the theme', await waitFor(() => js('!document.querySelector(".dialog") && document.documentElement.dataset.theme === "dark"')));

    // Esc closes the drawer first, the second Esc collapses.
    win().webContents.send('key:escape');
    check('esc closes drawer first', await waitFor(() => js('document.getElementById("drawer").hidden')));

    // Clicking blank board space closes the drawer and keeps a subtask edit still in its input;
    // clicking another card switches the drawer to that card instead of closing it.
    const drawerOpen = () => js('!document.getElementById("drawer").hidden');
    const drawerTitle = () => js('document.querySelector("#drawer .drawer-title") && document.querySelector("#drawer .drawer-title").value');
    const blank = await js('(() => { const r = document.getElementById("board").getBoundingClientRect(); return { x: Math.round(r.left + 300), y: Math.round(r.bottom - 120) }; })()');
    check('blank spot is board background', await js(`(() => { const n = document.elementFromPoint(${blank.x}, ${blank.y}); return !!n && !n.closest(".card, .cell button, .col-head, .lane-head, #drawer"); })()`));
    await click(await center('.card[data-color="orange"]'));
    check('card click opens the drawer', await waitFor(async () => (await drawerTitle()) === '修复 DCC 节点配置'));
    await js('(() => { const t = document.querySelector("#drawer .subtask-text"); t.focus(); t.select(); })()');
    await win().webContents.insertText('改 dts（已确认）');
    await click(blank);
    check('clicking blank space closes the drawer', await waitFor(async () => !(await drawerOpen())));
    check('closing keeps the subtask edit', await js('KanbanDomain.activeBoard(KanbanApp.getState()).cards.find((c) => c.title === "修复 DCC 节点配置").subtasks[0].text === "改 dts（已确认）"'));
    await click(await center('.card[data-color="orange"]'));
    await waitFor(drawerOpen);
    // Extra columns give the board a horizontal scrollbar; pressing it must not close the drawer.
    await js('(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); for (const n of ["X1", "X2", "X3"]) KanbanDomain.addColumn(b, n); KanbanApp.commit(); })()');
    await sleep(300);
    const scrollbar = await js('(() => { const b = document.getElementById("board"), r = b.getBoundingClientRect(); return b.scrollWidth > b.clientWidth ? { x: Math.round(r.left + 300), y: Math.round(r.top + b.clientTop + b.clientHeight + 4) } : null; })()');
    check('board has a horizontal scrollbar', !!scrollbar);
    if (scrollbar) {
      await click(scrollbar);
      await sleep(200);
      check('pressing the board scrollbar keeps the drawer', await drawerOpen());
    }
    await js('(() => { const b = KanbanDomain.activeBoard(KanbanApp.getState()); for (const c of b.columns.filter((x) => /^X\\d$/.test(x.name))) KanbanDomain.deleteColumn(b, c.id); KanbanApp.commit(); })()');
    await sleep(300);
    check('temporary columns removed', (await js('KanbanDomain.activeBoard(KanbanApp.getState()).columns.length')) === 4);
    const purple = await center('.card[data-color="purple"]');
    const under = await js(`(() => { const n = document.elementFromPoint(${purple.x}, ${purple.y}); return n ? (n.closest('.card') ? 'card:' + n.closest('.card').textContent.slice(0, 20) : n.className || n.tagName) : 'none'; })()`);
    await click(purple);
    check('clicking another card switches the drawer', await waitFor(async () => (await drawerTitle()) === '健身：练背'), `${await drawerTitle()} | under=${under} | at=${JSON.stringify(purple)}`);
    await click(blank);
    check('drawer closed again', await waitFor(async () => !(await drawerOpen())));
    // Language: settings switches everything to English; user content stays as it is.
    await js('document.getElementById("settings-btn").click()');
    await waitFor(() => js('!!document.querySelector(".dialog select[data-role=language]")'));
    await js('(() => { const s = document.querySelector(".dialog select[data-role=language]"); s.value = "en"; s.dispatchEvent(new Event("change")); document.querySelector(".dialog .btn-primary").click(); })()');
    check('settings switches to english', await waitFor(() => js('document.getElementById("add-column").textContent === "+ Column" && document.documentElement.lang === "en-US"')));
    check('english reaches menus and filters', await js('document.querySelector("#filter-color option[value=red] span[data-i18n]").textContent === "Red" && document.getElementById("search").placeholder.startsWith("Search")'));
    check('user names are not translated', await js('KanbanDomain.activeBoard(KanbanApp.getState()).columns.some((c) => c.name === "今天要做")'));
    check('tray follows the language', await waitFor(() => trayLabels().includes('Quit')), trayLabels().join(' | '));
    check('english language is saved', await waitFor(async () => { await js('KanbanApp.saveNow()'); return js('KanbanApp.getState().settings.language === "en"'); }));
    const enPoster = await exportShot('export-dark-en');
    check('export follows language and theme', enPoster.width >= 1840, JSON.stringify(enPoster));
    await sleep(300);
    await shot('expanded-lanes-dark-en');

    await js('KanbanApp.getState().settings.pinned = false');
    win().webContents.send('key:escape');
    check('second esc collapses', await waitFor(() => js('document.getElementById("app").classList.contains("collapsed")'), 3000));
    check('collapsed bounds after esc', await waitFor(() => same(win().getBounds(), boundsFor('collapsed'))));
    await sleep(300);
    await shot('collapsed');

    // Blur collapses when not pinned.
    await js('KanbanApp.setMode(true)');
    await waitFor(() => js('document.getElementById("app").classList.contains("expanded")'));
    await js('window.kanbanAPI.setPinned(false)');
    win().emit('blur');
    check('blur collapses when unpinned', await waitFor(() => same(win().getBounds(), boundsFor('collapsed')), 3000));
    await js('KanbanApp.saveNow()');
  } catch (e) {
    check('driver error', false, e.stack || e.message);
  } finally {
    fs.writeFileSync(process.env.KANBAN_SMOKE_OUT, JSON.stringify(results, null, 2));
    app.exit(0);
  }
};
