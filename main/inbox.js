// Inbox for scripts and AI assistants: drop <workspace>/inbox/*.json and the cards appear.
//
// Adapted from TO-DO Panel's todo-inbox (MIT, see NOTICE.md). The main process only reads and
// archives files; the renderer merges them into the board with KanbanDomain.mergeInboxImport,
// saves, and acknowledges with a report. Only then is the file moved to processed/ together
// with a .report.json, so a crash before saving simply replays the file (ids are stable).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const POLL_MS = 2000;
const SETTLE_MS = 1000; // a file must be untouched this long before it is read
const MAX_BYTES = 1024 * 1024;
const ACK_TIMEOUT_MS = 30000;

function stamp(date) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}-${p(date.getMilliseconds(), 3)}`;
}

function createInbox({ dir, deliver, log = () => {} }) {
  const processedDir = path.join(dir, 'processed');
  const inFlight = new Map(); // token -> { file, sentAt }
  let ready = false;
  let timer = null;
  let seq = 0;

  function archive(filePath, report) {
    fs.mkdirSync(processedDir, { recursive: true });
    const base = `${stamp(new Date())}-${path.basename(filePath)}`;
    let name = base;
    for (let i = 1; fs.existsSync(path.join(processedDir, name)); i++) name = base.replace(/\.json$/i, `-${i}.json`);
    let archivedAs = null;
    try {
      fs.renameSync(filePath, path.join(processedDir, name));
      archivedAs = `processed/${name}`;
    } catch (e) {
      log(`inbox: cannot archive ${filePath}: ${e.message}`);
    }
    const reportFile = path.join(processedDir, name.replace(/\.json$/i, '.report.json'));
    fs.writeFileSync(reportFile, JSON.stringify({ file: path.basename(filePath), processedAt: new Date().toISOString(), archivedAs, ...report }, null, 2));
  }

  function scan() {
    if (!ready) return;
    const now = Date.now();
    for (const [token, job] of inFlight) if (now - job.sentAt > ACK_TIMEOUT_MS) inFlight.delete(token);
    let names;
    try {
      fs.mkdirSync(dir, { recursive: true });
      names = fs.readdirSync(dir);
    } catch (e) {
      return;
    }
    for (const name of names) {
      if (name.startsWith('.') || !/\.json$/i.test(name)) continue;
      const filePath = path.join(dir, name);
      if ([...inFlight.values()].some((j) => j.file === filePath)) continue;
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch (e) {
        continue;
      }
      if (!stat.isFile() || now - stat.mtimeMs < SETTLE_MS) continue;
      if (stat.size > MAX_BYTES) {
        archive(filePath, { status: 'rejected', reason: '文件超过 1 MB', imported: [], skipped: [], warnings: [] });
        continue;
      }
      let text;
      try {
        text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      } catch (e) {
        continue;
      }
      let payload;
      try {
        payload = JSON.parse(text);
      } catch (e) {
        archive(filePath, { status: 'rejected', reason: `JSON 解析失败：${e.message}`, imported: [], skipped: [], warnings: [] });
        continue;
      }
      const token = `t${Date.now()}-${++seq}`;
      const hash = crypto.createHash('sha256').update(text).digest('hex');
      inFlight.set(token, { file: filePath, sentAt: now });
      deliver({ token, file: name, hash, payload });
    }
  }

  return {
    dir,
    start() {
      fs.mkdirSync(dir, { recursive: true });
      if (!timer) timer = setInterval(scan, POLL_MS);
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    /** The renderer has loaded its state and can merge. Called again after every reload. */
    setReady(value) {
      ready = value;
      inFlight.clear();
      if (ready) setTimeout(scan, 50);
    },
    /** The renderer saved the merge result; archive the file with its report. */
    ack(token, report) {
      const job = inFlight.get(token);
      if (!job) return false;
      inFlight.delete(token);
      archive(job.file, report || { status: 'none' });
      return true;
    },
  };
}

module.exports = { createInbox, POLL_MS, SETTLE_MS };
