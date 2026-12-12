/* ─────────────────────────────────────────────────────────────
   SERVICES/BACKUPSERVICE.JS — Offline & Rolling Auto-Backups
   ───────────────────────────────────────────────────────────── */

'use strict';

const BackupService = (() => {
  function buildBackupPayload(state) {
    return {
      appName: 'The Logs',
      version: '1.0',
      exportedAt: new Date().toISOString(),
      pages: state.pages,
      folders: state.folders,
      stickyNotes: state.stickyNotes,
      customTemplates: state.customTemplates,
      calendarPlans: state.calendarPlans || [],
      trash: state.trash,
      settings: state.settings,
    };
  }

  async function exportOfflineBackup(state) {
    const backupData = buildBackupPayload(state);
    const success = await StorageClient.exportBackup(backupData);
    if (success) {
      AppUtils.showToast('Backup exported successfully! 📁');
    }
    return success;
  }

  async function importOfflineBackup(onApplied) {
    let backupData;
    try {
      backupData = await StorageClient.importBackup();
    } catch (err) {
      alert('Import failed: ' + err.message);
      return;
    }

    if (!backupData) return;
    if (!backupData.pages && !backupData.folders) {
      alert('Invalid backup file format. Missing pages/folders data.');
      return;
    }

    openImportModal(backupData, onApplied);
  }

  function openImportModal(backupData, onApplied) {
    const existing = document.getElementById('import-backup-dialog');
    if (existing) existing.remove();

    const importedPageCount   = (backupData.pages || []).length;
    const importedFolderCount = (backupData.folders || []).length;

    const dialog = document.createElement('div');
    dialog.id = 'import-backup-dialog';
    dialog.className = 'move-folder-dialog';

    dialog.innerHTML = `
      <div class="mfd-inner" style="width: 420px;">
        <div class="mfd-title">Import Offline Backup</div>
        <p style="font-size: 13px; color: var(--text-secondary); line-height: 1.5;">
          Found <strong>${importedPageCount} pages</strong> and <strong>${importedFolderCount} folders</strong> in this backup file. How would you like to restore?
        </p>
        <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 4px;">
          <button id="import-btn-merge" class="primary-btn" style="justify-content: center;">
            🔀 Merge with existing workspace
          </button>
          <button id="import-btn-replace" class="danger-btn" style="justify-content: center; border-color: var(--danger);">
            ⚠️ Replace current workspace
          </button>
        </div>
        <div class="mfd-actions" style="margin-top: 6px;">
          <button id="import-btn-cancel" class="sidebar-footer-btn" style="width: auto;">Cancel</button>
        </div>
      </div>
    `;

    document.body.appendChild(dialog);

    document.getElementById('import-btn-cancel').addEventListener('click', () => dialog.remove());
    document.getElementById('import-btn-merge').addEventListener('click', async () => {
      dialog.remove();
      if (onApplied) await onApplied(backupData, 'merge');
    });
    document.getElementById('import-btn-replace').addEventListener('click', async () => {
      if (confirm('Are you sure you want to replace all current pages and folders with this backup?')) {
        dialog.remove();
        if (onApplied) await onApplied(backupData, 'replace');
      }
    });
  }

  async function runRollingBackup(state, persistSettingsFn, force = false) {
    const dir = state.settings.autoBackupDir;
    const enabled = state.settings.autoBackupEnabled;
    if (!dir || (!force && !enabled)) return false;

    const today = AppUtils.getLocalDateString();
    if (!force && state.settings.lastAutoBackupDate === today) return false;

    const payload = buildBackupPayload(state);
    const res = await StorageClient.writeRollingBackup({ dir, data: payload, maxKeep: 7 });
    if (res && res.ok) {
      state.settings.lastAutoBackupDate = today;
      if (persistSettingsFn) persistSettingsFn();
      return true;
    }
    return false;
  }

  return {
    buildBackupPayload,
    exportOfflineBackup,
    importOfflineBackup,
    runRollingBackup,
  };
})();

window.BackupService = BackupService;
