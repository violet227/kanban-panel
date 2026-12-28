// Screenshot driver, loaded by main.js through the KANBAN_SMOKE hook (see scripts/screenshots.js).
// Captures only the app's own window (webContents.capturePage), never the desktop behind it.
const fs = require('fs');
const path = require('path');
const { BrowserWindow, nativeImage, screen } = require('electron');

const MAX_WIDTH = 2000; // README shows them about 1000 CSS px wide: sharp on 2× screens
const BOARD = { width: 1260, height: 770 }; // DIP; smaller than the usual panel so text stays readable
const QUALITY = 0.9; // WebP (keeps the transparent corners), a tenth of the PNG size

module.exports = async function screenshots({ app, getWindow, boundsFor, renderBoardImage }) {
  const out = process.env.KANBAN_SHOTS_DIR;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = () => getWindow();
  const js = (code) => win().webContents.executeJavaScript(code, true);
  async function waitFor(fn, ms = 8000) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      try { if (await fn()) return true; } catch (e) { /* not yet */ }
      await sleep(100);
    }
    throw new Error(`timed out: ${fn}`);
  }
  // Chromium's own WebP encoder, in a hidden blank page (no CSP there to block the data: image).
  let encoder = null;
  async function save(name, image) {
    const img = image.getSize().width > MAX_WIDTH ? image.resize({ width: MAX_WIDTH, quality: 'best' }) : image;
    if (!encoder) {
      encoder = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
      await encoder.loadURL('about:blank');
    }
    const url = await encoder.webContents.executeJavaScript(`(async () => {
      const img = new Image();
      img.src = ${JSON.stringify(img.toDataURL())};
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', ${QUALITY});
    })()`);
    if (!url.startsWith('data:image/webp;base64,')) throw new Error(`${name}: no WebP encoder`);
    fs.writeFileSync(path.join(out, `${name}.webp`), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  }
  async function shot(name) {
    win().webContents.sendInputEvent({ type: 'mouseLeave', x: -1, y: -1 }); // no hover from the real pointer
    await sleep(250);
    await save(name, await win().webContents.capturePage());
  }

  try {
    await waitFor(() => js('document.body.dataset.ready === "true"'), 15000);
    await sleep(1500); // fonts, the strip's mini clothesline
    await shot('strip');

    // Main keeps the panel open even if focus moves away; the pin button itself stays off.
    await js('window.kanbanAPI.setPinned(true)');
    await js('KanbanApp.setMode(true)');
    const expanded = boundsFor('expanded');
    await waitFor(() => Math.abs(win().getBounds().height - expanded.height) <= 2); // fractional scale: ±1 px
    await sleep(900);
    const wa = screen.getPrimaryDisplay().workArea;
    const width = Math.min(BOARD.width, wa.width);
    win().setBounds({ x: wa.x + Math.round((wa.width - width) / 2), y: wa.y, width, height: Math.min(BOARD.height, wa.height) });
    await sleep(1500); // ropes re-laid out for the new width
    await shot('board');

    await js('KanbanDetail.open(KanbanApp.getState().timer.cardId)');
    await sleep(900);
    await shot('detail');
    await js('KanbanDetail.close()');
    await sleep(500);

    await js('KanbanApp.openArchive()');
    await waitFor(() => js('!!document.querySelector(".archive-item")'));
    await sleep(600);
    await shot('archive');
    await js('KanbanUI.closeTop()');
    await sleep(400);

    await save('poster', nativeImage.createFromBuffer(await renderBoardImage(await js('KanbanApp.exportPayload()'))));

    await js('document.getElementById("theme-btn").click()');
    await sleep(1000);
    await shot('dark');
  } catch (e) {
    fs.writeFileSync(path.join(out, 'error.txt'), String((e && e.stack) || e));
  }
  if (encoder) encoder.destroy();
  app.exit(0);
};
