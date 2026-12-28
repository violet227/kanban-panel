// Board image export. The poster (renderer/export.html) is laid out in a hidden offscreen window,
// then captured through the DevTools protocol with the viewport set to the poster's own size at
// 2x, so a board larger than the screen still comes out whole and sharp.
const { BrowserWindow } = require('electron');
const path = require('path');

const SCALE = 2;
const MAX_SIDE_PX = 16000; // stay under the GPU texture limit for very large boards
const TIMEOUT_MS = 30000;
const MAX_PAYLOAD_CHARS = 8 * 1024 * 1024;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Renders the payload (see KanbanApp.exportPayload) and resolves with PNG bytes. */
async function renderBoardImage(payload) {
  const json = JSON.stringify(payload);
  if (!payload || typeof payload !== 'object' || json.length > MAX_PAYLOAD_CHARS) throw new Error('invalid export payload');

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    frame: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  const work = (async () => {
    await win.loadFile(path.join(__dirname, '..', 'renderer', 'export.html'));
    const size = await win.webContents.executeJavaScript(`KanbanExport.render(${json})`, true);
    const scale = Math.max(0.25, Math.min(SCALE, MAX_SIDE_PX / size.width, MAX_SIDE_PX / size.height));
    const dbg = win.webContents.debugger;
    dbg.attach('1.3');
    await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: scale, mobile: false });
    await win.webContents.executeJavaScript('KanbanExport.settle()', true);
    const { data } = await dbg.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    return Buffer.from(data, 'base64');
  })();
  try {
    return await withTimeout(work, TIMEOUT_MS);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

/** "My board" + date → a safe default file name. */
function exportFileName(boardName, now = new Date()) {
  const safe = String(boardName || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60) || 'board';
  const p = (n) => String(n).padStart(2, '0');
  return `${safe}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.png`;
}

module.exports = { renderBoardImage, exportFileName };
