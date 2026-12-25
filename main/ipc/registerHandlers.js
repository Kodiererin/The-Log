const { app, BrowserWindow, ipcMain, dialog, clipboard, nativeImage } = require('electron');
const storageService = require('../services/storageService');
const attachmentService = require('../services/attachmentService');
const backupService = require('../services/backupService');
const exportService = require('../services/exportService');
const installRecoveryService = require('../services/installRecoveryService');
const { createPasscodeRecord, verifyPasscodeRecord } = require('../utils/crypto');

function registerIpcHandlers(getMainWindow, onReadyToClose, onStartupHealthy) {
  // Window controls
  ipcMain.on('window-minimize', () => {
    const win = getMainWindow();
    if (win) win.minimize();
  });
  ipcMain.on('window-maximize', () => {
    const win = getMainWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.on('window-close', () => {
    const win = getMainWindow();
    if (win) win.close();
  });
  ipcMain.on('app-ready-to-close', () => {
    try {
      const { userDataDir } = installRecoveryService.getDefaultPaths(app);
      installRecoveryService.updateGoodConfigMirror(userDataDir);
    } catch (_) {}
    if (onReadyToClose) onReadyToClose();
  });

  // Storage channels
  ipcMain.handle('get-pages',        () => storageService.getPages());
  ipcMain.handle('save-pages',       (_, pages) => storageService.savePages(pages));
  ipcMain.handle('get-trash',        () => storageService.getTrash());
  ipcMain.handle('save-trash',       (_, trash) => storageService.saveTrash(trash));
  ipcMain.handle('get-folders',      () => storageService.getFolders());
  ipcMain.handle('save-folders',     (_, folders) => storageService.saveFolders(folders));
  ipcMain.handle('get-sticky-notes', () => storageService.getStickyNotes());
  ipcMain.handle('save-sticky-notes',(_, notes) => storageService.saveStickyNotes(notes));
  ipcMain.handle('get-templates',    () => storageService.getTemplates());
  ipcMain.handle('save-templates',   (_, templates) => storageService.saveTemplates(templates));
  ipcMain.handle('get-snapshots',    () => storageService.getSnapshots());
  ipcMain.handle('save-snapshots',   (_, snapshots) => storageService.saveSnapshots(snapshots));
  ipcMain.handle('get-calendar-plans',  () => storageService.getCalendarPlans());
  ipcMain.handle('save-calendar-plans', (_, plans) => storageService.saveCalendarPlans(plans));
  ipcMain.handle('get-settings',     () => storageService.getSettings());
  ipcMain.handle('save-settings',    (_, settings) => storageService.saveSettings(settings));

  // Attachments
  ipcMain.handle('save-attachment', (_, payload) =>
    attachmentService.saveAttachment(app.getPath('userData'), payload)
  );
  ipcMain.handle('copy-image', (_, src) =>
    attachmentService.copyImageToClipboard({
      clipboard,
      nativeImage,
      userDataPath: app.getPath('userData'),
      src,
    })
  );
  ipcMain.handle('save-image-as', (_, src) =>
    attachmentService.saveImageAs({
      dialog,
      mainWindow: getMainWindow(),
      userDataPath: app.getPath('userData'),
      src,
    })
  );

  // Vault Passcode Lock
  ipcMain.handle('get-vault-lock-status', () => {
    const lock = storageService.getVaultLock();
    return { enabled: Boolean(lock && lock.enabled && lock.hash) };
  });
  ipcMain.handle('set-vault-lock', (_, { enabled, pin }) => {
    if (!enabled) {
      storageService.saveVaultLock({ enabled: false, salt: '', hash: '' });
      return { enabled: false };
    }
    const record = createPasscodeRecord(pin);
    storageService.saveVaultLock(record);
    return { enabled: true };
  });
  ipcMain.handle('verify-vault-lock', (_, pin) => {
    const lock = storageService.getVaultLock();
    return { ok: verifyPasscodeRecord(pin, lock) };
  });

  // Backup & Rolling Auto-Backup
  ipcMain.handle('export-backup',        (_, data) => backupService.exportBackup(dialog, getMainWindow(), data));
  ipcMain.handle('import-backup',        () => backupService.importBackup(dialog, getMainWindow()));
  ipcMain.handle('choose-backup-dir',    () => backupService.chooseBackupDir(dialog, getMainWindow()));
  ipcMain.handle('write-rolling-backup', (_, payload) => backupService.writeRollingBackup(payload));

  // Export & Import (Page + Notebook)
  ipcMain.handle('export-markdown',        (_, payload) => exportService.exportMarkdown(dialog, getMainWindow(), payload));
  ipcMain.handle('import-markdown',        () => exportService.importMarkdown(dialog, getMainWindow()));
  ipcMain.handle('export-pdf',             (_, payload) => exportService.exportPdf(dialog, getMainWindow(), payload));
  ipcMain.handle('export-folder-markdown', (_, payload) => exportService.exportFolderMarkdown(dialog, getMainWindow(), payload));
  ipcMain.handle('export-folder-pdf',      (_, payload) => exportService.exportFolderPdf(dialog, BrowserWindow, getMainWindow(), payload));

  // Install & Upgrade Recovery
  ipcMain.handle('notify-startup-healthy', () => {
    const { userDataDir } = installRecoveryService.getDefaultPaths(app);
    const state = installRecoveryService.markStartupHealthy({
      userDataDir,
      currentVersion: app.getVersion(),
    });
    if (onStartupHealthy) onStartupHealthy();
    return { ok: true, version: state.lastHealthyVersion };
  });

  ipcMain.handle('get-install-recovery-status', () => {
    const { userDataDir } = installRecoveryService.getDefaultPaths(app);
    return installRecoveryService.consumeRecoveryNotice({ userDataDir });
  });
}

module.exports = { registerIpcHandlers };
