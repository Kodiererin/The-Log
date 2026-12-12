const Store = require('electron-store');
const { app } = require('electron');
const { ensureValidUserData, getDefaultPaths } = require('./installRecoveryService');

let storeInstance = null;

function getStore() {
  if (!storeInstance) {
    try {
      if (app && typeof app.getPath === 'function') {
        const { userDataDir, installGuardDir, legacyUserDataDirs } = getDefaultPaths(app);
        ensureValidUserData({ userDataDir, installGuardDir, legacyUserDataDirs });
      }
    } catch (_) {}

    try {
      storeInstance = new Store();
    } catch (_) {
      // Fallback: clear corrupt file safely and re-open Store
      storeInstance = new Store({ clearInvalidConfig: true });
    }
  }
  return storeInstance;
}

const DEFAULT_SETTINGS = {
  theme: 'dark',
  sidebarWidth: 260,
  workspaceSort: 'manual',
};

const storageService = {
  getPages: () => getStore().get('pages', []),
  savePages: (pages) => { getStore().set('pages', pages); return true; },

  getTrash: () => getStore().get('trash', []),
  saveTrash: (trash) => { getStore().set('trash', trash); return true; },

  getFolders: () => getStore().get('folders', []),
  saveFolders: (folders) => { getStore().set('folders', folders); return true; },

  getStickyNotes: () => getStore().get('stickyNotes', []),
  saveStickyNotes: (notes) => { getStore().set('stickyNotes', notes); return true; },

  getTemplates: () => getStore().get('customTemplates', []),
  saveTemplates: (templates) => { getStore().set('customTemplates', templates); return true; },

  getSnapshots: () => getStore().get('snapshots', {}),
  saveSnapshots: (snapshots) => { getStore().set('snapshots', snapshots); return true; },

  getCalendarPlans: () => getStore().get('calendarPlans', []),
  saveCalendarPlans: (plans) => { getStore().set('calendarPlans', plans); return true; },

  getSettings: () => getStore().get('settings', DEFAULT_SETTINGS),
  saveSettings: (settings) => { getStore().set('settings', settings); return true; },

  getVaultLock: () => getStore().get('vaultLock', { enabled: false }),
  saveVaultLock: (lockData) => { getStore().set('vaultLock', lockData); return true; },
};

module.exports = storageService;
