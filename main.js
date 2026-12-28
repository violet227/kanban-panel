// Main process: the top-docked window, its collapse/expand state machine, tray, shortcut,
// storage, inbox and timer notifications.
//
// Window behaviour follows TO-DO Panel (MIT, see NOTICE.md):
// - setBounds is always instant; every visible animation is CSS in the renderer.
// - Expanding: the renderer first makes the strip transparent and waits two frames, then asks
//   for the big bounds, then plays its entrance. Collapsing: the renderer plays its exit and only
//   then asks for the small bounds; a watchdog collapses anyway if the renderer never answers.
// - Mode changes stay on the display the window is on; only "summon" actions (start, shortcut,
//   tray) follow the cursor.
const { app, BrowserWindow, screen, Tray, Menu, nativeImage, globalShortcut, ipcMain, Notification, shell, powerMonitor, dialog, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { panelBounds } = require('./main/geometry');
const { createStore } = require('./main/store');
const { createInbox } = require('./main/inbox');
const { iconPng } = require('./main/icon');
const { renderBoardImage, exportFileName } = require('./main/exporter');
const I18n = require('./renderer/i18n');

const { t } = I18n;

const APP_NAME = 'Kanban Panel';
const SHORTCUT = 'Control+Alt+K';
const COLLAPSE_WATCHDOG_MS = 700;
const QUIT_FLUSH_TIMEOUT_MS = 1500;

app.setName(APP_NAME);
app.setPath('userData', process.env.KANBAN_USER_DATA || path.join(app.getPath('appData'), APP_NAME));
if (process.platform === 'win32') app.setAppUserModelId('local.kanbanpanel.app');

const workspaceDir = path.join(app.getPath('userData'), 'workspace');
const store = createStore(workspaceDir);

// Native controls (date picker, number spinners) follow Chromium's locale, which can only be set
// before the app is ready, so it comes from the saved language; switching takes a restart there.
const saved = store.load();
I18n.setLanguage(saved && saved.settings && saved.settings.language);
app.commandLine.appendSwitch('lang', I18n.locale());

let mainWindow = null;
let tray = null;
let currentMode = 'collapsed';
let pinned = false;
let transientInteractions = 0; // native popups (date picker…) that steal focus without leaving the app
let collapseWatchdog = null;
let shortcutOk = false;
let timerAlarm = null;
let isQuitting = false;
let quitFlushed = false;
let exportFile = null; // chosen in the save dialog, written by the next file export
let lastExportDir = null;
let trayLabels = []; // for the smoke test

const inbox = createInbox({
  dir: path.join(workspaceDir, 'inbox'),
  deliver: (job) => send('inbox:import', job),
  log: (msg) => console.warn(msg),
});

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// ---------- geometry ----------

function cursorDisplay() {
  try {
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  } catch (e) {
    return screen.getPrimaryDisplay();
  }
}

function windowDisplay() {
  try {
    if (mainWindow) return screen.getDisplayMatching(mainWindow.getBounds());
  } catch (e) { /* fall through */ }
  return cursorDisplay();
}

function boundsFor(mode, display) {
  return panelBounds((display || windowDisplay()).workArea, mode === 'expanded');
}

function cancelWatchdog() {
  if (collapseWatchdog) clearTimeout(collapseWatchdog);
  collapseWatchdog = null;
}

function applyMode(mode, display) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  cancelWatchdog();
  mainWindow.setBounds(boundsFor(mode, display));
  mainWindow.setIgnoreMouseEvents(false);
  currentMode = mode;
  if (mode === 'expanded') {
    mainWindow.focus();
  }
  refreshTray();
}

/** Ask the renderer to play its exit; collapse natively anyway if it does not answer in time. */
function requestCollapse() {
  if (!mainWindow || currentMode !== 'expanded') return;
  cancelWatchdog();
  collapseWatchdog = setTimeout(() => {
    collapseWatchdog = null;
    if (currentMode === 'expanded') applyMode('collapsed');
  }, COLLAPSE_WATCHDOG_MS);
  send('window:request-collapse');
}

/** Shortcut / tray / second launch: show on the cursor's display and expand. */
function summon() {
  if (!mainWindow) return;
  if (!mainWindow.isVisible()) mainWindow.show();
  if (currentMode === 'expanded') {
    requestCollapse();
    return;
  }
  applyMode('collapsed', cursorDisplay());
  send('window:request-expand');
}

// ---------- window ----------

function createWindow() {
  const initial = boundsFor('collapsed', cursorDisplay());
  mainWindow = new BrowserWindow({
    ...initial,
    frame: false,
    transparent: true,
    // Without an explicit transparent colour the first frames after a resize paint the default
    // opaque background (a black flash) before the page catches up.
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    icon: nativeImage.createFromBuffer(iconPng(64)),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setMenu(null);

  // Only our own files; links open in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());

  // Escape is consumed before it reaches the page; forward it.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') send('key:escape');
  });

  mainWindow.on('blur', () => {
    if (pinned || transientInteractions > 0) return;
    requestCollapse();
  });

  mainWindow.webContents.on('did-start-loading', () => inbox.setReady(false));
  mainWindow.webContents.on('render-process-gone', () => inbox.setReady(false));

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { lang: I18n.getLanguage() } });
  mainWindow.once('ready-to-show', () => {
    applyMode('collapsed', cursorDisplay());
    mainWindow.showInactive();
  });
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
    refreshTray();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ---------- tray and shortcut ----------

// Run from source (npm start) the executable is plain electron.exe, so the login item has to
// pass the app folder too; get/set must use the same path + args to refer to the same entry.
const loginItem = () => (app.isPackaged ? {} : { path: process.execPath, args: [app.getAppPath()] });

function refreshTray() {
  if (!tray) return;
  const visible = !!(mainWindow && mainWindow.isVisible());
  const login = app.getLoginItemSettings(loginItem()).openAtLogin;
  const template = [
    { label: currentMode === 'expanded' ? t('tray.collapse') : t('tray.expand'), click: summon },
    { label: visible ? t('tray.hide') : t('tray.show'), click: () => (visible ? mainWindow.hide() : summon()) },
    { label: t('tray.pin'), type: 'checkbox', checked: pinned, click: (item) => send('settings:set-pinned', item.checked) },
    { type: 'separator' },
    { label: t('tray.openData'), click: () => shell.openPath(workspaceDir) },
    { label: t('tray.openInbox'), click: () => shell.openPath(inbox.dir) },
    { label: t(shortcutOk ? 'tray.shortcut' : 'tray.shortcutTaken', { key: 'Ctrl+Alt+K' }), enabled: false },
    { label: t('tray.login'), type: 'checkbox', checked: login, click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, ...loginItem() }); refreshTray(); } },
    { type: 'separator' },
    { label: t('tray.quit'), click: () => app.quit() },
  ];
  trayLabels = template.filter((item) => item.label).map((item) => item.label);
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  tray = new Tray(nativeImage.createFromBuffer(iconPng(32)));
  tray.setToolTip(APP_NAME);
  tray.on('click', summon);
  refreshTray();
}

// ---------- timer notifications ----------

// The renderer computes when the current timer phase ends; the main process owns the alarm so a
// throttled or reloading page can never miss it.
function scheduleTimer(alarm) {
  if (timerAlarm) clearTimeout(timerAlarm.handle);
  timerAlarm = null;
  if (!alarm || !Number.isFinite(alarm.at)) return;
  const fire = () => {
    timerAlarm = null;
    if (Notification.isSupported() && !process.env.KANBAN_SMOKE) new Notification({ title: alarm.title || t('timer.finished'), body: alarm.body || '', silent: false }).show();
    send('timer:due');
  };
  const delay = Math.max(0, alarm.at - Date.now());
  // setTimeout is capped at ~24.8 days; timer phases are minutes, but stay safe.
  timerAlarm = { handle: setTimeout(fire, Math.min(delay, 0x7fffffff)), at: alarm.at };
}

// ---------- IPC ----------

function fromMainWindow(event) {
  return mainWindow && event.sender === mainWindow.webContents;
}

function registerIpc() {
  ipcMain.handle('state:load', (event) => (fromMainWindow(event) ? store.load() : null));
  ipcMain.handle('state:save', (event, state) => {
    if (!fromMainWindow(event) || !state || typeof state !== 'object') return false;
    store.save(state);
    return true;
  });
  ipcMain.handle('window:set-mode', (event, mode) => {
    if (!fromMainWindow(event) || (mode !== 'expanded' && mode !== 'collapsed')) return null;
    applyMode(mode);
    return mainWindow.getBounds();
  });
  ipcMain.handle('window:set-pinned', (event, value) => {
    if (!fromMainWindow(event)) return false;
    pinned = !!value;
    refreshTray();
    return pinned;
  });
  ipcMain.handle('window:transient', (event, active) => {
    if (!fromMainWindow(event)) return 0;
    transientInteractions = Math.max(0, transientInteractions + (active ? 1 : -1));
    return transientInteractions;
  });
  ipcMain.handle('timer:schedule', (event, alarm) => {
    if (fromMainWindow(event)) scheduleTimer(alarm);
  });
  ipcMain.handle('shell:open-data', (event, which) => {
    if (fromMainWindow(event)) shell.openPath(which === 'inbox' ? inbox.dir : workspaceDir);
  });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataDir: workspaceDir,
    inboxDir: inbox.dir,
    shortcut: 'Ctrl+Alt+K',
    shortcutOk,
  }));
  ipcMain.handle('inbox:ready', (event) => {
    if (fromMainWindow(event)) inbox.setReady(true);
  });
  ipcMain.handle('inbox:ack', (event, token, report) => (fromMainWindow(event) ? inbox.ack(token, report) : false));
  ipcMain.handle('settings:set-language', (event, lang) => {
    if (!fromMainWindow(event)) return null;
    const applied = I18n.setLanguage(lang);
    refreshTray();
    return applied;
  });
  // Export, step 1 (file only): the save dialog. Only a path picked here is ever written to.
  ipcMain.handle('export:choose-file', async (event, boardName) => {
    if (!fromMainWindow(event)) return null;
    transientInteractions++; // the dialog takes focus; that must not collapse the panel
    try {
      const res = await dialog.showSaveDialog(mainWindow, {
        title: t('export.dialogTitle'),
        defaultPath: path.join(lastExportDir || app.getPath('pictures'), exportFileName(boardName)),
        filters: [{ name: t('export.fileType'), extensions: ['png'] }],
      });
      if (res.canceled || !res.filePath) return null;
      exportFile = /\.png$/i.test(res.filePath) ? res.filePath : `${res.filePath}.png`;
      lastExportDir = path.dirname(exportFile);
      return { name: path.basename(exportFile) };
    } finally {
      transientInteractions = Math.max(0, transientInteractions - 1);
    }
  });
  // Export, step 2: render the poster, then copy it or write it to the chosen file.
  ipcMain.handle('export:image', async (event, payload, target) => {
    if (!fromMainWindow(event)) throw new Error('not allowed');
    if (target === 'file' && !exportFile) throw new Error('no file chosen');
    const png = await renderBoardImage(payload);
    if (target === 'clipboard') {
      clipboard.writeImage(nativeImage.createFromBuffer(png));
      return { ok: true };
    }
    const file = exportFile;
    exportFile = null;
    fs.writeFileSync(file, png);
    return { ok: true, name: path.basename(file) };
  });
  ipcMain.handle('state:flushed', (event) => {
    if (!fromMainWindow(event)) return;
    quitFlushed = true;
    if (isQuitting) app.quit();
  });
}

// ---------- lifecycle ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', summon);

  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    createTray();
    inbox.start();
    shortcutOk = globalShortcut.register(SHORTCUT, summon);
    refreshTray();

    const reposition = () => mainWindow && mainWindow.setBounds(boundsFor(currentMode));
    screen.on('display-metrics-changed', reposition);
    screen.on('display-removed', reposition);
    screen.on('display-added', reposition);
    powerMonitor.on('resume', () => send('timer:due')); // re-check phases after sleep

    if (process.env.KANBAN_SMOKE) {
      require(path.resolve(process.env.KANBAN_SMOKE))({ app, getWindow: () => mainWindow, workspaceDir, inboxDir: inbox.dir, boundsFor, summon, renderBoardImage, trayLabels: () => trayLabels });
    }
  });

  // Give the renderer a moment to write its debounced save before quitting.
  app.on('before-quit', (event) => {
    isQuitting = true;
    if (quitFlushed || !mainWindow || mainWindow.isDestroyed()) return;
    event.preventDefault();
    send('state:flush');
    setTimeout(() => {
      quitFlushed = true;
      app.quit();
    }, QUIT_FLUSH_TIMEOUT_MS);
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    inbox.stop();
  });

  app.on('window-all-closed', () => { /* stay in the tray */ });
}

