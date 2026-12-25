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

  // Custom Templates & Snapshots
  getTemplates:  () => ipcRenderer.invoke('get-templates'),
  saveTemplates: (templates) => ipcRenderer.invoke('save-templates', templates),
  getSnapshots:  () => ipcRenderer.invoke('get-snapshots'),
  saveSnapshots: (snapshots) => ipcRenderer.invoke('save-snapshots', snapshots),

  // Calendar Plans & Goals
  getCalendarPlans:  () => ipcRenderer.invoke('get-calendar-plans'),
  saveCalendarPlans: (plans) => ipcRenderer.invoke('save-calendar-plans', plans),

  // External Attachments
  saveAttachment: (payload) => ipcRenderer.invoke('save-attachment', payload),
  copyImage:      (src) => ipcRenderer.invoke('copy-image', src),
  saveImageAs:    (src) => ipcRenderer.invoke('save-image-as', src),

  // Vault Passcode Lock
  getVaultLockStatus: () => ipcRenderer.invoke('get-vault-lock-status'),
  setVaultLock:       (payload) => ipcRenderer.invoke('set-vault-lock', payload),
  verifyVaultLock:    (pin) => ipcRenderer.invoke('verify-vault-lock', pin),

  // Auto Rolling Backup & Notebook Export
  chooseBackupDir:      () => ipcRenderer.invoke('choose-backup-dir'),
  writeRollingBackup:   (payload) => ipcRenderer.invoke('write-rolling-backup', payload),
  exportFolderMarkdown: (payload) => ipcRenderer.invoke('export-folder-markdown', payload),
  exportFolderPdf:      (payload) => ipcRenderer.invoke('export-folder-pdf', payload),

  // Settings
  getSettings:  () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),

  // Backup Export & Import
  exportBackup: (data) => ipcRenderer.invoke('export-backup', data),
  importBackup: ()     => ipcRenderer.invoke('import-backup'),
  exportMarkdown: (data) => ipcRenderer.invoke('export-markdown', data),
  exportPdf: (data) => ipcRenderer.invoke('export-pdf', data),
  importMarkdown: () => ipcRenderer.invoke('import-markdown'),

  // Install & Upgrade Recovery
  notifyStartupHealthy:      () => ipcRenderer.invoke('notify-startup-healthy'),
  getInstallRecoveryStatus:  () => ipcRenderer.invoke('get-install-recovery-status'),
});
