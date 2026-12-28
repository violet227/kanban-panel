// board.json persistence. Every write goes to a temp file first and is renamed over the old one,
// after the previous good copy has been kept as board.json.bak, so a crash never leaves half a
// file and a corrupt main file falls back to the last good one.
const fs = require('fs');
const path = require('path');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return undefined;
  }
}

function renameWithRetry(from, to) {
  // Windows can briefly refuse a rename while an antivirus or indexer holds the file.
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (attempt >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      const until = Date.now() + 40 * (attempt + 1);
      while (Date.now() < until) { /* short synchronous back-off */ }
    }
  }
}

function createStore(dir) {
  const file = path.join(dir, 'board.json');
  const backup = `${file}.bak`;

  function load() {
    const main = readJson(file);
    if (main !== undefined) return main;
    const bak = readJson(backup);
    return bak === undefined ? null : bak;
  }

  function save(state) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, JSON.stringify(state));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(file) && readJson(file) !== undefined) {
      try { fs.copyFileSync(file, backup); } catch (e) { /* backup is best effort */ }
    }
    renameWithRetry(tmp, file);
  }

  return { file, load, save };
}

module.exports = { createStore };
