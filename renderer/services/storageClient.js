/* ─────────────────────────────────────────────────────────────
   SERVICES/STORAGECLIENT.JS — Renderer IPC Data Access Layer
   ───────────────────────────────────────────────────────────── */

'use strict';

const StorageClient = (() => {
  const api = () => window.api || {};

  return {
    // Load & persist collections
    getPages:        () => api().getPages(),
    savePages:       (pages) => api().savePages(pages),
    getTrash:        () => api().getTrash(),
    saveTrash:       (trash) => api().saveTrash(trash),
    getFolders:      () => api().getFolders(),
    saveFolders:     (folders) => api().saveFolders(folders),
    getStickyNotes:  () => api().getStickyNotes(),
    saveStickyNotes: (notes) => api().saveStickyNotes(notes),
    getTemplates:    () => api().getTemplates(),
    saveTemplates:   (templates) => api().saveTemplates(templates),
    getSnapshots:      () => api().getSnapshots(),
    saveSnapshots:     (snapshots) => api().saveSnapshots(snapshots),
    getCalendarPlans:  () => (api().getCalendarPlans ? api().getCalendarPlans() : Promise.resolve([])),
    saveCalendarPlans: (plans) => (api().saveCalendarPlans ? api().saveCalendarPlans(plans) : Promise.resolve(true)),
    getSettings:       () => api().getSettings(),
    saveSettings:    (settings) => api().saveSettings(settings),

    // Attachments & Vault Lock
    saveAttachment:     (payload) => api().saveAttachment(payload),
    copyImage:          (src) => (api().copyImage ? api().copyImage(src) : Promise.resolve({ ok: false })),
    saveImageAs:        (src) => (api().saveImageAs ? api().saveImageAs(src) : Promise.resolve({ ok: false })),
    getVaultLockStatus: () => api().getVaultLockStatus(),
    setVaultLock:       (payload) => api().setVaultLock(payload),
    verifyVaultLock:    (pin) => api().verifyVaultLock(pin),

    // Backup & Export
    exportBackup:         (data) => api().exportBackup(data),
    importBackup:         () => api().importBackup(),
    chooseBackupDir:      () => api().chooseBackupDir(),
    writeRollingBackup:   (payload) => api().writeRollingBackup(payload),
    exportMarkdown:       (payload) => api().exportMarkdown(payload),
    importMarkdown:       () => api().importMarkdown(),
    exportPdf:            (payload) => api().exportPdf(payload),
    exportFolderMarkdown: (payload) => api().exportFolderMarkdown(payload),
    exportFolderPdf:      (payload) => api().exportFolderPdf(payload),

    // Install & Upgrade Recovery
    notifyStartupHealthy:     () => (api().notifyStartupHealthy ? api().notifyStartupHealthy() : Promise.resolve(null)),
    getInstallRecoveryStatus: () => (api().getInstallRecoveryStatus ? api().getInstallRecoveryStatus() : Promise.resolve(null)),
  };
})();

window.StorageClient = StorageClient;
