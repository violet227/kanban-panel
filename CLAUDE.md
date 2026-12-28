# Kanban Panel — notes for AI assistants

Personal kanban board for Windows in a top-docked floating window (strip 240×38 at the top of the
work area → expands to a large board). Electron 44 + plain HTML/CSS/JS, no build step, no framework.
User-facing docs: `README.md` / `README.zh-CN.md` (short, with screenshots) and `docs/guide.md` /
`docs/guide.en.md` (full reference); keep the Chinese and English versions in step. Window behaviour
and the inbox are adapted from [TO-DO Panel](https://github.com/xiaopu-ai/TO-DO-Panel) (MIT, `NOTICE.md`).

## Commands

```
npm start            # run
npm test             # unit tests + two-phase Electron smoke test (writes tests/_shots/*.png)
npm run test:unit    # unit tests only
npm run screenshots  # regenerate docs/images/{zh,en}/*.webp from demo data (pops a window briefly)
npm run build:win    # dist/: NSIS installer + zip — only when the user explicitly asks
```

`build:win` first draws `build/icon.png` from `main/icon.js` (not committed). Behind the GFW set
`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` and
`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`.
The packaged app runs the smoke driver too: launch `dist/win-unpacked/Kanban Panel.exe` with the
env vars from `scripts/test-all.js`. Bump `version` in package.json and add a `CHANGELOG.md` entry
per release.

ELECTRON_RUN_AS_NODE is set inside VS Code / Claude Code shells and turns electron.exe into Node;
`scripts/test-all.js` deletes it for the child. Do the same if you launch Electron yourself.

## Rules

- All board rules (moving, ordering, completion, timers, inbox merge) are pure functions in
  `renderer/domain.js` with tests in `tests/domain.test.js`. Views stay thin.
- Main-process `setBounds` is always instant; visible motion is CSS (`.app.opening/expanded/closing`).
  Collapse = renderer plays its exit, then `window:set-mode collapsed`; main has a watchdog.
- Renderer reaches the main process only through `preload.js` (`window.kanbanAPI`); contextIsolation
  and sandbox stay on; CSP forbids inline styles, so set styles via `el.style.setProperty`.
- Colours, sizes and radii are CSS variables at the top of `renderer/styles.css`. `:root` is the dark
  theme and `:root[data-theme="light"]` overrides every colour token: a new colour needs a token in
  both (and in the `prefers-reduced-transparency` block if it is translucent). `renderer/theme.js`
  (loaded in `<head>`) sets `data-theme`; the preference is `settings.theme` in board.json.
- Every UI string goes through `KanbanI18n.t(key, params)` (`renderer/i18n.js`, shared with main and
  the export poster); add each new key to both `zh` and `en` — `tests/i18n.test.js` fails otherwise.
  Static markup uses `data-i18n*` attributes. User content (board/column/lane/card names) is never
  translated. Inbox report reasons stay Chinese (machine-facing).
- Swimlanes are clotheslines (design from Hangline/Tendedero, MIT, credited in NOTICE.md):
  `board.js` `layoutRopes()` draws each `.lane-rope` svg at the grid's measured width and sets
  `--hang` (how far the sagging line has dropped) and `--lean` (its slope) on every cell; cards
  rotate by `--lean` + their stable `--tilt` around the clip (`.card::before`). Call
  `KanbanBoard.render` (it lays the lines out itself) rather than building grid markup elsewhere.
  The maths (sag for a load, parabola drop/lean, tilt, the damped spring, which cards were hung
  up / taken off / stowed between two renders) is the pure UMD module `renderer/clothesline.js`,
  unit-tested in `tests/clothesline.test.js` — keep DOM out of it.
- Playful effects are `settings.fun` (default on), passed to render as `ctx.fun`. When on: each line
  sags with the visible cards on it (done cards are off the line, `.card.folded` in a `.cell.basket`),
  a kicked line springs in a rAF loop that moves the path and the lane's cells (`--bob`), cards just
  moved into a done column get `.stow` plus `KanbanFun.confetti` (`renderer/fun.js`), overdue/today
  cards get `.weather` rain/sun, and the strip draws a mini line (`KanbanFun.paintStrip`). When off,
  everything renders as before. Every animation must also stop under `prefers-reduced-motion`.
- Export image: `renderer/export.html` + `export.js` lay out a poster from
  `KanbanApp.exportPayload()`; `main/exporter.js` renders it in a hidden offscreen window and captures
  it via CDP (`Emulation.setDeviceMetricsOverride` at 2x + `Page.captureScreenshot`), so boards
  larger than the screen export whole. Files are only written to a path picked in the save dialog.
- Native popups that steal focus (date picker) must call `kanbanAPI.transient(true/false)` so blur
  does not collapse the panel. Dialogs are in-page (`ui.js`), never `window.prompt/confirm`.
- The inbox only appends cards; the renderer acks after saving, then main archives the file.
- Undo (`renderer/history.js`, tested in `tests/history.test.js`): `commit()` records each change
  as a field-level diff of `state.boards` against a baseline; pass `{ undo: label }` (and
  `undoKey` to merge typing into one field). Changes the app makes by itself — timer logs, inbox
  imports, auto archive, repeat cards, folding a lane, switching boards — must use
  `commit({ history: false })` (or `history.sync`) so undoing an older step never reverts them.
- Archive: archived cards live in `board.archive` (not `board.cards`), keep their column/lane, and
  get `archivedAt`; restore sets `restoredAt`, which restarts the `settings.archiveDays` clock.
  Repeat rules live in `board.recurring`; `D.runRecurring` / `D.autoArchive` run from
  `housekeeping()` at start and every minute. Dates are local `YYYY-MM-DD` strings.
