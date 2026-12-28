#!/usr/bin/env node
// Adds cards to Kanban Panel by writing a JSON file into its inbox. The app picks it up within a
// few seconds (it must be running; otherwise on its next start). No dependencies.
//
//   node add-card.js --title "Review patch" --column "今天要做" --color red --due 2026-12-20
//   node add-card.js --title "Prepare the weekly sync" --subtask "Numbers" --subtask "Slides"
//   echo '[{"title":"A"},{"title":"B","column":"进行中"}]' | node add-card.js --stdin
//
// Options: --title --description --board --column --swimlane --color --due --subtask (repeatable)
//          --id --stdin --inbox <dir> (default: %APPDATA%\Kanban Panel\workspace\inbox, or $KANBAN_INBOX)
const fs = require('fs');
const os = require('os');
const path = require('path');

const COLORS = ['none', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'gray'];

function defaultInbox() {
  if (process.env.KANBAN_INBOX) return process.env.KANBAN_INBOX;
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Kanban Panel', 'workspace', 'inbox');
}

function parseArgs(argv) {
  const opts = { subtasks: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} 需要一个值`);
      return argv[++i];
    };
    switch (arg) {
      case '--title': opts.title = value(); break;
      case '--description': case '--desc': opts.description = value(); break;
      case '--board': opts.board = value(); break;
      case '--column': opts.column = value(); break;
      case '--swimlane': case '--lane': opts.swimlane = value(); break;
      case '--color': opts.color = value(); break;
      case '--due': opts.due = value(); break;
      case '--subtask': opts.subtasks.push(value()); break;
      case '--id': opts.id = value(); break;
      case '--inbox': opts.inbox = value(); break;
      case '--stdin': opts.stdin = true; break;
      case '-h': case '--help': opts.help = true; break;
      default: throw new Error(`未知参数 ${arg}`);
    }
  }
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (opts.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
    return;
  }

  let cards;
  if (opts.stdin) {
    const text = fs.readFileSync(0, 'utf8');
    const parsed = JSON.parse(text);
    cards = Array.isArray(parsed) ? parsed : parsed.cards;
    if (!Array.isArray(cards)) throw new Error('stdin 必须是卡片数组或 { "cards": [...] }');
  } else {
    if (!opts.title || !opts.title.trim()) {
      console.error('缺少 --title（或用 --stdin 传入 JSON）');
      process.exit(2);
    }
    if (opts.color && !COLORS.includes(opts.color)) {
      console.error(`--color 只能是：${COLORS.join(' ')}`);
      process.exit(2);
    }
    const card = { title: opts.title.trim() };
    for (const key of ['description', 'board', 'column', 'swimlane', 'color', 'due', 'id']) if (opts[key]) card[key] = opts[key];
    if (opts.subtasks.length) card.subtasks = opts.subtasks;
    cards = [card];
  }

  const inbox = path.resolve(opts.inbox || defaultInbox());
  fs.mkdirSync(inbox, { recursive: true });
  const name = `card-${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 7)}.json`;
  const tmp = path.join(inbox, `.${name}.tmp`); // dot-files are ignored until renamed
  fs.writeFileSync(tmp, JSON.stringify({ cards }, null, 2));
  fs.renameSync(tmp, path.join(inbox, name));
  console.log(`已放入收件箱：${path.join(inbox, name)}（${cards.length} 张卡片）`);
  console.log(`处理结果会写到 ${path.join(inbox, 'processed')} 下的 .report.json`);
}

main();
