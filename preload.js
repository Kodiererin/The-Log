const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Window controls
  windowMinimize: () => ipcRenderer.send('window-minimize'),
  windowMaximize: () => ipcRenderer.send('window-maximize'),
  windowClose:    () => ipcRenderer.send('window-close'),
  onWindowStateChanged: (cb) => ipcRenderer.on('window-state-changed', (_, state) => cb(state)),
  onBeforeClose: (cb) => ipcRenderer.on('app-before-close', () => cb()),
  readyToClose: () => ipcRenderer.send('app-ready-to-close'),

  // Pages
  getPages:  () => ipcRenderer.invoke('get-pages'),
  savePages: (pages) => ipcRenderer.invoke('save-pages', pages),

  // Trash
  getTrash:  () => ipcRenderer.invoke('get-trash'),
  saveTrash: (trash) => ipcRenderer.invoke('save-trash', trash),

  // Folders
  getFolders:  () => ipcRenderer.invoke('get-folders'),
  saveFolders: (folders) => ipcRenderer.invoke('save-folders', folders),

  // Sticky Notes
  getStickyNotes:  () => ipcRenderer.invoke('get-sticky-notes'),
  saveStickyNotes: (notes) => ipcRenderer.invoke('save-sticky-notes', notes),

  // Settings
  getSettings:  () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),

  // Backup Export & Import
  exportBackup: (data) => ipcRenderer.invoke('export-backup', data),
  importBackup: ()     => ipcRenderer.invoke('import-backup'),
  exportMarkdown: (data) => ipcRenderer.invoke('export-markdown', data),
  exportPdf: (data) => ipcRenderer.invoke('export-pdf', data),
  importMarkdown: () => ipcRenderer.invoke('import-markdown'),
});
