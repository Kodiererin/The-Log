const Store = require('electron-store');

const store = new Store();

const DEFAULT_SETTINGS = {
  theme: 'dark',
  sidebarWidth: 260,
  workspaceSort: 'manual',
};

const storageService = {
  getPages: () => store.get('pages', []),
  savePages: (pages) => { store.set('pages', pages); return true; },

  getTrash: () => store.get('trash', []),
  saveTrash: (trash) => { store.set('trash', trash); return true; },

  getFolders: () => store.get('folders', []),
  saveFolders: (folders) => { store.set('folders', folders); return true; },

  getStickyNotes: () => store.get('stickyNotes', []),
  saveStickyNotes: (notes) => { store.set('stickyNotes', notes); return true; },

  getTemplates: () => store.get('customTemplates', []),
  saveTemplates: (templates) => { store.set('customTemplates', templates); return true; },

  getSnapshots: () => store.get('snapshots', {}),
  saveSnapshots: (snapshots) => { store.set('snapshots', snapshots); return true; },

  getSettings: () => store.get('settings', DEFAULT_SETTINGS),
  saveSettings: (settings) => { store.set('settings', settings); return true; },

  getVaultLock: () => store.get('vaultLock', { enabled: false }),
  saveVaultLock: (lockData) => { store.set('vaultLock', lockData); return true; },
};

module.exports = storageService;
