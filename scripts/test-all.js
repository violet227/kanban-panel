// npm test: unit tests, then the Electron smoke test in two phases against one temporary profile
// (the second launch checks what the first one saved).
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
// VS Code and Claude Code set ELECTRON_RUN_AS_NODE, which makes electron.exe behave as plain Node;
// the variable must be absent (an empty value still counts).
function run(cmd, args, extra) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  return spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env, timeout: 180000 });
}

const unitFiles = fs.readdirSync(path.join(root, 'tests')).filter((n) => n.endsWith('.test.js')).map((n) => path.join('tests', n));
if (run(process.execPath, ['--test', ...unitFiles]).status !== 0) process.exit(1);

const electron = require('electron');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kanban-smoke-'));
let failed = 0;
for (const phase of ['first', 'restart']) {
  const out = path.join(profile, `result-${phase}.json`);
  const env = { KANBAN_NODE: process.execPath, KANBAN_USER_DATA: profile, KANBAN_SMOKE: path.join(root, 'tests', 'smoke.electron.js'), KANBAN_SMOKE_PHASE: phase, KANBAN_SMOKE_OUT: out };
  run(electron, ['.'], env);
  const results = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : [{ name: `${phase}: no result file`, ok: false }];
  console.log(`\nSmoke (${phase}):`);
  for (const r of results) {
    console.log(`  ${r.ok ? '✔' : '✖'} ${r.name}${r.ok || !r.detail ? '' : ` — ${r.detail}`}`);
    if (!r.ok) failed++;
  }
}
console.log(failed ? `\n${failed} smoke check(s) failed` : '\nAll smoke checks passed');
process.exit(failed ? 1 : 0);
