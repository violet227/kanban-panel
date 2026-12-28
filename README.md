<div align="center">

<img src="docs/images/icon.png" width="88" alt="Kanban Panel">

# Kanban Panel

A personal kanban board docked to the top of your screen. Most of the time it is a small strip;
click it and the whole board drops down, then tucks itself away when you are done.

[![Windows 10 | 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4)](#download)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Electron 44](https://img.shields.io/badge/Electron-44-47848F)](https://www.electronjs.org/)

**English** · [简体中文](README.zh-CN.md)

</div>

![Kanban Panel](docs/images/en/board.webp)

## Features

- **Out of the way**: collapsed, it is a strip at the top centre of the screen showing how many cards are due today, or the pomodoro countdown. Click it or press `Ctrl+Alt+K` to expand; click elsewhere or press `Esc` to collapse. Pin it to keep it open.
- **A full board**: columns, swimlanes and multiple boards; drag and drop; colours, due dates, subtasks and WIP limits; filter by text, colour or date.
- **Pomodoro and time tracking**: a pomodoro timer or a stopwatch logs time on the card and sends a notification when time is up.
- **Repeating cards**: daily, on weekdays, on chosen days of the week or on a day of the month; a new card appears when the day comes.
- **Undo and archive**: `Ctrl+Z` undoes the last 50 steps; cards done for more than 7 days are archived automatically and can be searched and restored.
- **Export as an image**: save the whole board as a PNG, or copy it to the clipboard.
- **Cards from scripts and AI tools**: drop a JSON file into the inbox, or use the bundled command-line script.
- **A little fun**: swimlanes are clotheslines with cards pegged on them, sagging as they fill up; finished cards are folded into the done column with a burst of confetti. You can turn this off in Settings.
- **Your data stays local**: one JSON file on your machine, no network, no account.
- Chinese / English; light, dark or follow the system.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/en/detail.webp" alt="Card details"></td>
    <td width="50%"><img src="docs/images/en/dark.webp" alt="Dark theme"></td>
  </tr>
  <tr>
    <td align="center">Card details: repeat, subtasks, pomodoro</td>
    <td align="center">Dark theme</td>
  </tr>
  <tr>
    <td><img src="docs/images/en/archive.webp" alt="Archive"></td>
    <td><img src="docs/images/en/poster.webp" alt="Exported board image"></td>
  </tr>
  <tr>
    <td align="center">Archive: search and restore</td>
    <td align="center">Exported board image</td>
  </tr>
</table>

The collapsed strip, with a pomodoro running and today's cards on its mini clothesline:

<img src="docs/images/en/strip.webp" width="240" alt="The collapsed strip">

## Download

Check [Releases](https://github.com/violet227/kanban-panel/releases) for Windows packages. Choose x64 for a 64-bit Intel or AMD PC, or ARM64 for a Windows on Arm PC.
If no packages are available, see [Build from source](#build-from-source).

| File | What it is |
|---|---|
| `KanbanPanel-Setup-<version>-x64.exe` | x64 installer |
| `KanbanPanel-Setup-<version>-arm64.exe` | ARM64 installer |
| `KanbanPanel-<version>-win-x64.zip` | x64 portable: unzip into a folder and run `Kanban Panel.exe` |

The installer is not code-signed, so Windows may say "Windows protected your PC". Click
**More info → Run anyway**.

## Getting started

| To | Do this |
|---|---|
| Expand / collapse | Click the strip or press `Ctrl+Alt+K`; click outside the board or press `Esc` to collapse |
| Add a card | "+ Add card" at the bottom of a cell, then Enter |
| Move a card | Drag it to any column and swimlane |
| Edit a card | Click it to open the details: colour, due date, repeat, description, subtasks, timer |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` |
| Pin | 📌 in the top bar: stays open when you switch to another window |
| Start at login | Right-click the tray icon → **Start at login** |

Every feature, setting and the inbox format are in the **[User guide](docs/guide.en.md)**.

## Add cards from a script

Put a JSON file into the inbox `%APPDATA%\Kanban Panel\workspace\inbox\` and the cards appear on the
board within a few seconds:

```powershell
'[{"title":"Weekly report","column":"Today","color":"green","due":"2027-01-08"}]' |
  Set-Content "$env:APPDATA\Kanban Panel\workspace\inbox\weekly.json" -Encoding utf8
```

With Node.js installed you can also use the bundled script `resources\app\scripts\add-card.js`
(the installer puts it under `%LOCALAPPDATA%\Programs\Kanban Panel\`):

```bash
node add-card.js --title "Prepare the weekly sync" --column "Today" --subtask "Numbers" --subtask "Slides"
```

Point an AI assistant such as Claude Code at this script and it can add tasks to your board for you.

## Data

Everything is in `%APPDATA%\Kanban Panel\workspace\board.json`; the previous version is kept as
`board.json.bak`. Back up that folder. Uninstalling the app does not delete it.

## Build from source

Requires Node.js 22 or later.

```bash
npm install
npm start            # run
npm test             # unit tests + Electron smoke test
npm run build:win         # x64 installer and portable ZIP
npm run build:win:arm64   # ARM64 installer
```

See [User guide · Development](docs/guide.en.md#development) for how the code is organised.

## Credits

- [TO-DO Panel](https://github.com/xiaopu-ai/TO-DO-Panel) (MIT): the top-docked window behaviour and the script inbox
- Hangline / Tendedero (MIT): the clothesline swimlane design
- Features inspired by [KanbanFlow](https://kanbanflow.com)

Full notices are in [NOTICE.md](NOTICE.md).

## License

[MIT](LICENSE)
