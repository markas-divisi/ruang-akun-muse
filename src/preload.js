const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ruang', {
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  activate: (id) => ipcRenderer.send('activate', id),
  reload: () => ipcRenderer.send('reload'),
  home: () => ipcRenderer.send('home'),
  toggleTheme: () => ipcRenderer.send('toggle-theme'),
  add: (name, service, url) => ipcRenderer.invoke('add-account', name, service, url),
  update: (id, patch) => ipcRenderer.invoke('update-account', id, patch),
  remove: (id) => ipcRenderer.invoke('remove-account', id),
  pickIcon: (id) => ipcRenderer.invoke('pick-icon', id),
  clearIcon: (id) => ipcRenderer.invoke('clear-icon', id),
  resetPermissions: (id) => ipcRenderer.invoke('reset-permissions', id),
  exportSettings: () => ipcRenderer.invoke('export-settings'),
  importSettings: () => ipcRenderer.invoke('import-settings'),
  makeShortcut: () => ipcRenderer.invoke('make-shortcut'),
  broadcast: (ids, text) => ipcRenderer.invoke('broadcast', ids, text),
  onUpdateStatus: (fn) => ipcRenderer.on('update-status', (_e, s) => fn(s)),
  installUpdate: () => ipcRenderer.send('install-update')
});
