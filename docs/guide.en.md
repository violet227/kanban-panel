# User guide

[简体中文](guide.md) · **English** · [Back to README](../README.md)

- [Expand and collapse](#expand-and-collapse)
- [Cards](#cards)
- [Columns, swimlanes and boards](#columns-swimlanes-and-boards)
- [Pomodoro and stopwatch](#pomodoro-and-stopwatch)
- [Undo and redo](#undo-and-redo)
- [Archive](#archive)
- [Repeating cards](#repeating-cards)
- [Search and filters](#search-and-filters)
- [Export as an image](#export-as-an-image)
- [Playful effects](#playful-effects)
- [Settings and tray](#settings-and-tray)
- [Inbox](#inbox)
- [Data](#data)
- [Development](#development)

## Expand and collapse

- **Expand**: click the strip at the top centre of the screen, press the global shortcut `Ctrl+Alt+K`, or click the tray icon.
- **Collapse**: click anywhere outside the board, press `Esc`, click an empty part of the top bar or the title at the top left, or click `⌃` at the top right.
- **Pin** 📌: a pinned board stays open when you switch to another window, so you can keep it in view while you work. The tray menu can toggle it too.
- With several displays, the board opened with the shortcut or from the tray appears on the display the mouse is on.

## Cards

- **Add**: click "+ Add card" at the bottom of a cell and press Enter; you can type the next one straight away. `Shift+Enter` adds a line break.
- **Move**: drag a card to any position in any column and swimlane. Press `Esc` while dragging to cancel.
- **Details**: click a card to open its details on the right. There you can change the title, colour, due date, repeat, description and subtasks; start a pomodoro or the stopwatch; see and add logged time; archive or delete the card. Click outside the details, press `Esc` or click `×` to close them; whatever you were editing is saved first. Clicking another card switches straight to it.
- **Due dates**: cards due today are orange and overdue cards are red. The strip shows "N due today".
- **Deleting** no longer asks for confirmation. A message at the bottom says the card was deleted and offers **Undo**.

## Columns, swimlanes and boards

- **Columns**: the `⋯` in a column header lets you rename it, set a WIP limit (the header turns red above it), mark it as the done column, move it left or right, or delete it. A column that still has cards cannot be deleted. The done column's menu also has "Archive all cards in this column".
- **The done column**: a card dragged into it gets its completion time, its title is struck through, and its due date no longer warns.
- **Swimlanes**: add one with "+ Lane" in the top bar. Each swimlane is a clothesline with the cards pegged on it. Click a lane header to fold the lane; its `⋯` lets you rename it, move it up or down, or delete it (its cards move to the first lane).
- **Boards**: click the board name in the top bar to switch, create (with the four default columns), rename or delete boards. The same menu has "Repeating cards (N)…", which lists the board's repeat rules.

## Pomodoro and stopwatch

- **Pomodoro**: 25 minutes of work, a 5-minute short break, and a 15-minute long break after every 4 pomodoros; all of these can be changed in Settings. Only work time is logged on the card, not breaks. When a break ends, the timer waits until you start the next pomodoro, so time away from your desk is not counted as work.
- When time is up, Windows shows a notification and the strip flashes. While collapsed, the strip shows the countdown.
- **Stopwatch**: logs the time from start to stop on the card.
- Only one timer runs at a time. Starting one on another card stops the current one and logs its time first.
- In the card details you can see and delete time entries, and add time by hand.

## Undo and redo

- `Ctrl+Z` undoes and `Ctrl+Y` (or `Ctrl+Shift+Z`) redoes, up to 50 steps.
- You can undo adding, moving, editing, deleting and archiving cards, and changes to columns, swimlanes and boards. Continuous typing counts as one step.
- Time logs, inbox imports, automatic archiving, cards created by repeat rules, folding a lane and switching boards are not recorded, so undoing an earlier step never takes them back.
- While the cursor is in a text box, `Ctrl+Z` only undoes the text.

## Archive

- Cards that have been done for more than 7 days move to the archive automatically. Change the number of days in Settings; 0 turns automatic archiving off. A card with a running timer is never archived.
- The archive icon in the top bar opens the archive. Search archived cards, restore one to its original column and swimlane, or delete it for good (that can be undone too).
- A restored card starts its 7 days again.

## Repeating cards

- In the card details, under **Repeat**, choose Daily, Weekdays (Mon–Fri), Weekly (pick the days) or Monthly (pick the day; in shorter months the last day is used).
- From then on, this card is the current one. If it has no due date yet, it gets the next day the rule falls on.
- On the next such day, a new card is copied from the latest one: same title, description, colour and subtasks (unticked), due that day, in the column and swimlane where the repeat was set.
- While the previous card is not done, no new copy is added. If the computer was off on some of the days, only the latest one is made up.
- Repeating cards show a ↻. "Repeating cards (N)…" in the board menu lists every rule and can stop it.

## Search and filters

The search box in the top bar searches titles, descriptions and subtasks; separate several words with spaces. The two drop-downs next to it filter by colour and due date.

## Export as an image

Click the image icon in the top bar and choose "Save as image…" for a PNG file, or "Copy to clipboard" to paste it into a chat or a document.

The image is a full snapshot of the current board at 2× resolution, complete even when the board is larger than the screen. It shows the board name, the date, the number of cards, how many are done, due today and overdue, the total time logged and the overall progress. It follows the current theme, language and filters.

## Playful effects

On by default; turn them off in Settings. If animation effects are turned off in Windows settings, only the still effects remain.

- **Lines sag with their load**: the more cards a swimlane holds, the lower its line hangs. Hanging a card makes the line dip and bounce; taking one off makes it spring back up.
- **Dropping a card into the done column**: the peg pops off, the card is folded into the done column (lying flat without a peg, with folded layers showing along its bottom edge), and a little confetti flies. Done cards do not weigh on the line.
- **Weather**: a small rain cloud floats over overdue cards; cards due today have a little sun and a warm glow. Exported images show them too, standing still.
- **A mini clothesline on the strip**: each card due today or overdue hangs a small square in its colour. During pomodoro work a small tomato swings on it; during breaks it stays still.

## Settings and tray

`⚙` in the top bar opens Settings:

- **Language**: 中文 / English. The interface, tray menu, notifications and exported images switch at once; the date picker's format changes the next time the app starts. Board, column, lane and card names are your own content and are never translated; boards created afterwards use the new language's default column names.
- **Appearance**: follow the system, dark or light. A choice previews immediately, and Cancel puts the old one back. The ☾ / ☀ button in the top bar switches between dark and light in one click.
- Playful effects on or off, pomodoro lengths, the long-break interval, and after how many days done cards are archived.
- Where the data folder and the inbox are, with buttons to open them.

Right-click the tray icon to expand or collapse the board, show or hide the strip, pin, open the data folder or the inbox, start at login, or quit. If another app has taken the shortcut, the menu says so.

## Inbox

Put a JSON file into the inbox and the cards appear on the board within a few seconds. The app has to be running; otherwise the file is handled the next time it starts.

- Inbox: `%APPDATA%\Kanban Panel\workspace\inbox\`. Settings has a button that opens it.
- Format: a top-level array, or `{ "cards": [...] }`. When you write a file yourself, write it under a name starting with `.` first and then rename it to `*.json`, so a half-written file is never read.

| Field | Required | Notes |
|---|---|---|
| `title` | yes | Up to 200 characters |
| `board` / `column` / `swimlane` | no | Matched by name (case-insensitive, surrounding spaces ignored). Without a match, the card goes to the first column and first swimlane of the current board, and the report says so |
| `description` | no | Description |
| `color` | no | `red` `orange` `yellow` `green` `cyan` `blue` `purple` `gray` `none` |
| `due` | no | `2026-12-20`, an ISO timestamp, or milliseconds since the epoch |
| `subtasks` | no | Array of strings |
| `id` | no | Letters, digits and `. _ : -`, up to 128 characters; an id that already exists is skipped. Without one, an id is made from the file's content hash plus the position, so dropping the same file twice adds nothing new |

A processed file moves to `inbox\processed\` with a `.report.json` of the same name next to it. Its
`status` is `imported` (everything imported), `partial` (some cards imported), `none` (nothing new)
or `rejected` (unreadable, for example invalid JSON or larger than 1 MB). The report lists the cards
imported, why any were skipped, and any warnings. One file can hold up to 200 cards.

### add-card.js

The bundled command-line script (needs Node.js) writes the inbox file for you:

```bash
node add-card.js --title "Review the design" --column "Today" --color red --due 2027-01-08
node add-card.js --title "Prepare the weekly sync" --subtask "Numbers" --subtask "Slides"
echo [{"title":"A"},{"title":"B","column":"Doing"}] | node add-card.js --stdin
```

Options: `--title` `--description` `--board` `--column` `--swimlane` `--color` `--due` `--subtask`
(repeatable) `--id` `--stdin` `--inbox <dir>` (defaults to the inbox above, or the `KANBAN_INBOX`
environment variable).

Where it is: `%LOCALAPPDATA%\Programs\Kanban Panel\resources\app\scripts\` for the installed app,
`resources\app\scripts\` inside the unzipped folder, and `scripts\` in the source. In Claude Code you
can simply say: "Use `node <path>\add-card.js` to add these to the Today column of my board."

## Data

- Everything is in `%APPDATA%\Kanban Panel\workspace\board.json`. Each save writes a temporary file and then replaces the old one; the previous version is kept as `board.json.bak`. Back up that folder.
- Uninstalling the app does not delete your data.
- No network, no account, no cloud sync.

## Development

```bash
npm install
npm start            # run
npm test             # unit tests + the two-phase Electron smoke test (screenshots in tests/_shots/)
npm run test:unit    # unit tests only
npm run screenshots  # regenerate the screenshots in docs/images/ from demo data (shows a window briefly)
npm run build:win         # x64 installer and portable ZIP
npm run build:win:arm64   # ARM64 installer
```

npm 11 does not run dependencies' install scripts by default, so after `npm install` the Electron
binary may be missing (`node_modules/electron/dist` does not exist). Fetch it once with
`node node_modules/electron/install.js`.

```
main.js                  main process: window and expand/collapse state machine, tray, shortcut, storage, inbox, timer alarms
main/geometry.js         size and position of the strip and the expanded panel (pure functions)
main/store.js            atomic reads and writes of board.json
main/inbox.js            inbox polling and archiving
main/exporter.js         renders the exported image in an offscreen window
main/icon.js             the app and tray icon, drawn in code
preload.js               window.kanbanAPI, the only bridge the renderer has
renderer/domain.js       data model and every rule (pure functions, unit-tested)
renderer/history.js      undo / redo (restores only the fields a step changed)
renderer/clothesline.js  clothesline maths: sag, lean, spring
renderer/board.js        board grid               renderer/dnd.js      drag and drop
renderer/card-detail.js  card details             renderer/timer.js    pomodoro / stopwatch
renderer/ui.js           menus, dialogs, toasts   renderer/app.js      shell and wiring
renderer/fun.js          confetti, the strip's mini clothesline
renderer/export.*        layout of the exported image
scripts/                 add-card.js, test runner, screenshot and icon scripts
tests/                   unit tests + smoke test
```

Rule changes (moving cards, timers, imports, archiving, repeats) go into `renderer/domain.js`, with
tests in `tests/`. Main-process `setBounds` is always instant and every visible animation is CSS;
colours, sizes and radii are the CSS variables at the top of `renderer/styles.css`. Every UI string
goes through `renderer/i18n.js`, in both Chinese and English.
