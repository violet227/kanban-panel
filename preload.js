// The renderer's only door to the main process.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('kanbanAPI', {
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (state) => ipcRenderer.invoke('state:save', state),
  stateFlushed: () => ipcRenderer.invoke('state:flushed'),
  setMode: (mode) => ipcRenderer.invoke('window:set-mode', mode),
  setPinned: (value) => ipcRenderer.invoke('window:set-pinned', value),
  transient: (active) => ipcRenderer.invoke('window:transient', active),
  scheduleTimer: (alarm) => ipcRenderer.invoke('timer:schedule', alarm),
  openData: (which) => ipcRenderer.invoke('shell:open-data', which),
  getInfo: () => ipcRenderer.invoke('app:info'),
  inboxReady: () => ipcRenderer.invoke('inbox:ready'),
  inboxAck: (token, report) => ipcRenderer.invoke('inbox:ack', token, report),
  setLanguage: (lang) => ipcRenderer.invoke('settings:set-language', lang),
  exportChooseFile: (boardName) => ipcRenderer.invoke('export:choose-file', boardName),
  exportImage: (payload, target) => ipcRenderer.invoke('export:image', payload, target),
  onRequestCollapse: on('window:request-collapse'),
  onRequestExpand: on('window:request-expand'),
  onEscape: on('key:escape'),
  onTimerDue: on('timer:due'),
  onInboxImport: on('inbox:import'),
  onFlush: on('state:flush'),
  onSetPinned: on('settings:set-pinned'),
});
