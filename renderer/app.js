/* ─────────────────────────────────────────────────────────────
   APP.JS — Main Application Logic
   State management, page/folder CRUD, tags, routing, theme,
   offline backup export & import
   ───────────────────────────────────────────────────────────── */

'use strict';

// ── App State ────────────────────────────────────────────────
const AppState = {
  pages: [],
  trash: [],
  folders: [],           // [{ id, name }]
  settings: { theme: 'dark', sidebarWidth: 260 },
  activePage: null,
  activeView: 'empty',
  editorReady: false,
  collapsedFolders: new Set(),
};

let _lucideScheduled = false;
function refreshIcons() {
  if (_lucideScheduled) return;
  _lucideScheduled = true;
  requestAnimationFrame(() => {
    lucide.createIcons();
    _lucideScheduled = false;
  });
}

function generateId() {
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function debounce(fn, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

// ── Storage Helpers ──────────────────────────────────────────
async function loadData() {
  const [pages, trash, settings, folders] = await Promise.all([
    window.api.getPages(),
    window.api.getTrash(),
    window.api.getSettings(),
    window.api.getFolders(),
  ]);
  AppState.pages   = pages   || [];
  AppState.trash   = trash   || [];
  AppState.folders = folders || [];
  AppState.settings = settings || { theme: 'dark', sidebarWidth: 260 };
}

const persistPages = debounce(async () => {
  await window.api.savePages(AppState.pages);
}, 300);

const persistTrash = debounce(async () => {
  await window.api.saveTrash(AppState.trash);
}, 300);

const persistSettings = debounce(async () => {
  await window.api.saveSettings(AppState.settings);
}, 500);

const persistFolders = debounce(async () => {
  await window.api.saveFolders(AppState.folders);
}, 300);

// ── Page CRUD ────────────────────────────────────────────────
function createPage(icon = '📄', title = '', folderId = null) {
  const page = {
    id: generateId(),
    icon,
    title,
    content: '',
    bookmarked: false,
    tags: [],
    folderId: folderId || null,
    folderName: folderId ? (AppState.folders.find(f => f.id === folderId) || {}).name : null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  AppState.pages.unshift(page);
  persistPages();
  return page;
}

function createPageInFolder(folderId) {
  const page = createPage('📄', '', folderId);
  if (window.SidebarModule) window.SidebarModule.render();
  navigateToPage(page.id);
  return page;
}

function getPage(id) {
  return AppState.pages.find(p => p.id === id) || null;
}

function updatePage(id, changes) {
  const idx = AppState.pages.findIndex(p => p.id === id);
  if (idx === -1) return;
  AppState.pages[idx] = { ...AppState.pages[idx], ...changes, updatedAt: Date.now() };
  persistPages();
  return AppState.pages[idx];
}



function deletePage(id) {
  const page = getPage(id);
  if (!page) return;
  const trashEntry = { ...page, deletedAt: Date.now() };
  AppState.trash.unshift(trashEntry);
  AppState.pages = AppState.pages.filter(p => p.id !== id);
  window.api.savePages(AppState.pages);
  window.api.saveTrash(AppState.trash);
  return page;
}

function duplicatePage(id) {
  const page = getPage(id);
  if (!page) return;
  const copy = {
    ...page,
    id: generateId(),
    title: page.title ? `${page.title} (Copy)` : 'Copy',
    bookmarked: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const idx = AppState.pages.findIndex(p => p.id === id);
  AppState.pages.splice(idx + 1, 0, copy);
  persistPages();
  return copy;
}

function restorePage(id) {
  const page = AppState.trash.find(p => p.id === id);
  if (!page) return;
  const { deletedAt, ...restored } = page;
  AppState.pages.unshift(restored);
  AppState.trash = AppState.trash.filter(p => p.id !== id);
  window.api.savePages(AppState.pages);
  window.api.saveTrash(AppState.trash);
  return restored;
}

function permanentlyDeletePage(id) {
  AppState.trash = AppState.trash.filter(p => p.id !== id);
  persistTrash();
}

function emptyTrash() {
  AppState.trash = [];
  persistTrash();
}

// ── Tags ─────────────────────────────────────────────────────
function addTagToPage(pageId, tag) {
  const page = getPage(pageId);
  if (!page) return;
  const tags = page.tags || [];
  const normalised = tag.trim().toLowerCase();
  if (!normalised || tags.includes(normalised)) return;
  updatePage(pageId, { tags: [...tags, normalised] });
}

function removeTagFromPage(pageId, tag) {
  const page = getPage(pageId);
  if (!page) return;
  updatePage(pageId, { tags: (page.tags || []).filter(t => t !== tag) });
}

function getAllTags() {
  const tagSet = new Set();
  AppState.pages.forEach(p => (p.tags || []).forEach(t => tagSet.add(t)));
  return [...tagSet].sort();
}

// ── Folders ──────────────────────────────────────────────────
function createFolder(name) {
  const folder = { id: generateId(), name: name || 'New Folder', createdAt: Date.now() };
  AppState.folders.push(folder);
  persistFolders();
  return folder;
}

function renameFolderById(folderId, newName) {
  const folder = AppState.folders.find(f => f.id === folderId);
  if (!folder) return;
  folder.name = newName;
  AppState.pages.forEach(p => { if (p.folderId === folderId) p.folderName = newName; });
  persistFolders();
  persistPages();
}

function updateFolderIcon(folderId, icon) {
  const folder = AppState.folders.find(f => f.id === folderId);
  if (!folder) return;
  folder.icon = icon;
  persistFolders();
  if (window.SidebarModule) window.SidebarModule.render();
}

function deleteFolder(folderId) {
  AppState.folders = AppState.folders.filter(f => f.id !== folderId);
  AppState.pages.forEach(p => { if (p.folderId === folderId) { p.folderId = null; p.folderName = null; } });
  persistFolders();
  persistPages();
  if (window.SidebarModule) window.SidebarModule.render();
}

function movePageToFolder(pageId, folderId) {
  const page = getPage(pageId);
  if (!page) return;
  const folder = folderId ? AppState.folders.find(f => f.id === folderId) : null;
  updatePage(pageId, {
    folderId: folder ? folder.id : null,
    folderName: folder ? folder.name : null,
  });
  if (window.SidebarModule) window.SidebarModule.render();
}

// ── Move-to-folder dialog ─────────────────────────────────────
function openMoveFolderDialog(pageId) {
  const page = getPage(pageId);
  if (!page) return;

  const existing = document.getElementById('move-folder-dialog');
  if (existing) existing.remove();

  const dialog = document.createElement('div');
  dialog.id = 'move-folder-dialog';
  dialog.className = 'move-folder-dialog';

  const folders = AppState.folders;
  let folderOptions = `<option value="">— No Folder —</option>`;
  folders.forEach(f => {
    const sel = f.id === page.folderId ? 'selected' : '';
    folderOptions += `<option value="${f.id}" ${sel}>${escapeHtmlGlobal(f.name)}</option>`;
  });

  dialog.innerHTML = `
    <div class="mfd-inner">
      <div class="mfd-title">Move to Folder</div>
      <select id="mfd-select" class="mfd-select">${folderOptions}</select>
      <div class="mfd-new-row">
        <input id="mfd-new-input" class="mfd-new-input" placeholder="Or type to create new folder…" />
        <button id="mfd-new-btn" class="primary-btn mfd-new-btn">Create</button>
      </div>
      <div class="mfd-actions">
        <button id="mfd-cancel" class="danger-btn">Cancel</button>
        <button id="mfd-confirm" class="primary-btn">Move</button>
      </div>
    </div>
  `;

  document.body.appendChild(dialog);

  document.getElementById('mfd-cancel').addEventListener('click', () => dialog.remove());
  document.getElementById('mfd-confirm').addEventListener('click', () => {
    const sel = document.getElementById('mfd-select').value;
    movePageToFolder(pageId, sel || null);
    dialog.remove();
  });
  document.getElementById('mfd-new-btn').addEventListener('click', () => {
    const name = document.getElementById('mfd-new-input').value.trim();
    if (!name) return;
    const folder = createFolder(name);
    const select = document.getElementById('mfd-select');
    const opt = document.createElement('option');
    opt.value = folder.id;
    opt.textContent = folder.name;
    opt.selected = true;
    select.appendChild(opt);
    document.getElementById('mfd-new-input').value = '';
    if (window.SidebarModule) window.SidebarModule.render();
  });
}

// ── Offline Backup Export & Import ────────────────────────────
async function exportOfflineBackup() {
  const backupData = {
    appName: 'The Logs',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    pages: AppState.pages,
    folders: AppState.folders,
    trash: AppState.trash,
    settings: AppState.settings,
  };

  const success = await window.api.exportBackup(backupData);
  if (success) {
    showToast('Backup exported successfully! 📁');
  }
}

async function importOfflineBackup() {
  let backupData;
  try {
    backupData = await window.api.importBackup();
  } catch (err) {
    alert('Import failed: ' + err.message);
    return;
  }

  if (!backupData) return;

  if (!backupData.pages && !backupData.folders) {
    alert('Invalid backup file format. Missing pages/folders data.');
    return;
  }

  openImportModal(backupData);
}

function openImportModal(backupData) {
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
    await applyImportData(backupData, 'merge');
  });

  document.getElementById('import-btn-replace').addEventListener('click', async () => {
    if (confirm('Are you sure you want to replace all current pages and folders with this backup?')) {
      dialog.remove();
      await applyImportData(backupData, 'replace');
    }
  });
}

async function applyImportData(backupData, mode) {
  if (mode === 'replace') {
    AppState.pages   = backupData.pages   || [];
    AppState.folders = backupData.folders || [];
    AppState.trash   = backupData.trash   || [];
    if (backupData.settings) AppState.settings = { ...AppState.settings, ...backupData.settings };
  } else {
    const existingPageIds   = new Set(AppState.pages.map(p => p.id));
    const existingFolderIds = new Set(AppState.folders.map(f => f.id));

    (backupData.folders || []).forEach(f => {
      if (!existingFolderIds.has(f.id)) AppState.folders.push(f);
    });
    (backupData.pages || []).forEach(p => {
      if (!existingPageIds.has(p.id)) AppState.pages.push(p);
    });
    (backupData.trash || []).forEach(t => {
      if (!AppState.trash.some(existing => existing.id === t.id)) AppState.trash.push(t);
    });
  }

  await window.api.savePages(AppState.pages);
  await window.api.saveFolders(AppState.folders);
  await window.api.saveTrash(AppState.trash);
  await window.api.saveSettings(AppState.settings);

  if (window.SidebarModule) window.SidebarModule.render();

  if (AppState.pages.length > 0) {
    navigateToPage(AppState.pages[0].id);
  } else {
    showView('empty');
  }

  showToast(`Backup restored successfully (${mode} mode)! 🎉`);
}

function showToast(message) {
  const existing = document.getElementById('app-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'app-toast';
  toast.className = 'app-toast';
  toast.textContent = message;

  document.body.appendChild(toast);
  setTimeout(() => toast.classList.add('show'), 10);
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 250);
  }, 3000);
}

// ── Bookmark ─────────────────────────────────────────────────
function toggleBookmark(id) {
  const page = getPage(id);
  if (!page) return;
  const newState = !page.bookmarked;
  updatePage(id, { bookmarked: newState });

  if (AppState.activePage === id) updateBookmarkBtn(newState);
  if (window.SidebarModule) window.SidebarModule.render();
  return newState;
}

function updateBookmarkBtn(isBookmarked) {
  const btn = document.getElementById('btn-bookmark-page');
  if (!btn) return;
  if (isBookmarked) {
    btn.classList.add('bookmarked');
    btn.title = 'Unpin this note';
    btn.querySelector('i').setAttribute('data-lucide', 'pin-off');
  } else {
    btn.classList.remove('bookmarked');
    btn.title = 'Pin this note';
    btn.querySelector('i').setAttribute('data-lucide', 'pin');
  }
  refreshIcons();
}

// ── View Routing ─────────────────────────────────────────────
function showView(view) {
  const emptyState = document.getElementById('empty-state');
  const editorArea = document.getElementById('editor-area');
  const trashView  = document.getElementById('trash-view');
  const graphView  = document.getElementById('graph-view');

  emptyState.classList.add('hidden');
  editorArea.classList.add('hidden');
  trashView.classList.add('hidden');
  if (graphView) graphView.classList.add('hidden');

  AppState.activeView = view;

  if (view === 'editor') {
    editorArea.classList.remove('hidden');
  } else if (view === 'trash') {
    trashView.classList.remove('hidden');
    renderTrashView();
  } else if (view === 'graph') {
    if (graphView) {
      graphView.classList.remove('hidden');
      renderGraphView();
    }
  } else {
    emptyState.classList.remove('hidden');
  }
}

function navigateToPage(id) {
  const page = getPage(id);
  if (!page) return;

  if (AppState.activePage && window.EditorModule) {
    window.EditorModule.saveCurrent();
  }

  AppState.activePage = id;
  showView('editor');

  if (window.SidebarModule) window.SidebarModule.setActive(id);
  if (window.EditorModule && AppState.editorReady) window.EditorModule.loadPage(page);

  updateBookmarkBtn(page.bookmarked || false);
}

// ── Theme ────────────────────────────────────────────────────
function applyTheme(theme) {
  document.body.classList.remove('theme-dark', 'theme-light');
  document.body.classList.add(`theme-${theme}`);
  AppState.settings.theme = theme;
  persistSettings();

  const themeBtn = document.getElementById('btn-theme');
  const icon = themeBtn.querySelector('i');
  const label = themeBtn.querySelector('span');

  if (theme === 'dark') {
    icon.setAttribute('data-lucide', 'moon');
    label.textContent = 'Dark Mode';
  } else {
    icon.setAttribute('data-lucide', 'sun');
    label.textContent = 'Light Mode';
  }
  refreshIcons();
}

function toggleTheme() {
  applyTheme(AppState.settings.theme === 'dark' ? 'light' : 'dark');
}

// ── Trash View ────────────────────────────────────────────────
function renderTrashView() {
  const list = document.getElementById('trash-list');
  const emptyState = document.getElementById('trash-empty-state');

  list.innerHTML = '';

  if (AppState.trash.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }

  emptyState.classList.add('hidden');

  AppState.trash.forEach(page => {
    const li = document.createElement('li');
    li.className = 'trash-item';
    li.innerHTML = `
      <div class="trash-item-info">
        <span class="trash-item-icon">${page.icon || '📄'}</span>
        <span>${escapeHtmlGlobal(page.title || 'Untitled')}</span>
      </div>
      <div class="trash-item-actions">
        <button class="restore-btn" data-id="${page.id}">
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 .49-3.96"></path></svg>
          Restore
        </button>
        <button class="perm-delete-btn" data-id="${page.id}">Delete</button>
      </div>
    `;
    list.appendChild(li);
  });

  list.querySelectorAll('.restore-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      restorePage(btn.dataset.id);
      if (window.SidebarModule) window.SidebarModule.render();
      renderTrashView();
    });
  });

  list.querySelectorAll('.perm-delete-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      permanentlyDeletePage(btn.dataset.id);
      renderTrashView();
    });
  });
}

function escapeHtmlGlobal(str) {
  const div = document.createElement('div');
  div.appendChild(document.createTextNode(str));
  return div.innerHTML;
}

// ── Window Controls ──────────────────────────────────────────
function initWindowControls() {
  document.getElementById('btn-minimize').addEventListener('click', () => window.api.windowMinimize());
  document.getElementById('btn-maximize').addEventListener('click', () => window.api.windowMaximize());
  document.getElementById('btn-close').addEventListener('click', () => window.api.windowClose());

  window.api.onWindowStateChanged((state) => {
    const icon = document.querySelector('#btn-maximize i');
    if (state === 'maximized') icon.setAttribute('data-lucide', 'minimize-2');
    else icon.setAttribute('data-lucide', 'maximize-2');
    refreshIcons();
  });
}

// ── Sidebar Resize ───────────────────────────────────────────
function initSidebarResize() {
  const resizer  = document.getElementById('sidebar-resizer');
  const sidebar  = document.getElementById('sidebar');
  let isResizing = false;
  let startX, startWidth;

  resizer.addEventListener('mousedown', (e) => {
    isResizing = true;
    startX = e.clientX;
    startWidth = sidebar.getBoundingClientRect().width;
    resizer.classList.add('dragging');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const newWidth = Math.min(480, Math.max(180, startWidth + (e.clientX - startX)));
    sidebar.style.width = newWidth + 'px';
    AppState.settings.sidebarWidth = newWidth;
    persistSettings();
  });

  document.addEventListener('mouseup', () => {
    if (!isResizing) return;
    isResizing = false;
    resizer.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  });
}

// ── Keyboard Shortcuts ───────────────────────────────────────
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      if (window.SearchModule) window.SearchModule.open();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
      e.preventDefault();
      createNewPageAndNavigate();
    }
  });
}

function createNewPageAndNavigate() {
  const page = createPage('📄', '');
  if (window.SidebarModule) window.SidebarModule.render();
  navigateToPage(page.id);
}

const EMOJIS = [
  '📄','📝','📚','📖','💡','🎯','🚀','⭐','🔥','💎','🎨','🎵',
  '📊','📈','💻','🖥️','🛠️','⚙️','🔑','🔒','📌','📎','✏️','🖊️',
  '🌟','🌈','🌙','☀️','⚡','🎲','🏆','🎉','💬','📅','🗒️','🗂️',
  '💼','🧠','🔬','🌍','🏠','❤️','🧩','🌸','🍀','🦋','🎭','🔮',
];

function openEmojiPicker(anchorEl, onSelect) {
  const picker = document.getElementById('emoji-picker');
  const grid   = document.getElementById('emoji-grid');

  grid.innerHTML = '';
  EMOJIS.forEach(emoji => {
    const btn = document.createElement('button');
    btn.textContent = emoji;
    btn.title = emoji;
    btn.addEventListener('click', () => {
      onSelect(emoji);
      picker.classList.add('hidden');
    });
    grid.appendChild(btn);
  });

  const rect = anchorEl.getBoundingClientRect();
  picker.style.top  = (rect.bottom + 4) + 'px';
  picker.style.left = rect.left + 'px';
  picker.classList.remove('hidden');
}

document.addEventListener('click', (e) => {
  const picker   = document.getElementById('emoji-picker');
  const ctxMenu  = document.getElementById('context-menu');
  const folderCtx = document.getElementById('folder-context-menu');

  if (!picker.classList.contains('hidden') && !picker.contains(e.target)) {
    picker.classList.add('hidden');
  }
  if (!ctxMenu.classList.contains('hidden') && !ctxMenu.contains(e.target)) {
    ctxMenu.classList.add('hidden');
  }
  if (folderCtx && !folderCtx.classList.contains('hidden') && !folderCtx.contains(e.target)) {
    folderCtx.classList.add('hidden');
  }

  const mfd = document.getElementById('move-folder-dialog');
  if (mfd && !mfd.querySelector('.mfd-inner').contains(e.target)) {
    mfd.remove();
  }

  const ibd = document.getElementById('import-backup-dialog');
  if (ibd && !ibd.querySelector('.mfd-inner').contains(e.target)) {
    ibd.remove();
  }
});

function openTagPanel(pageId) {
  const panel = document.getElementById('tag-panel');
  if (!panel) return;
  panel.dataset.pageId = pageId;
  const page = getPage(pageId);
  if (!page) return;

  renderTagPanel(page);
  panel.classList.remove('hidden');
}

function renderTagPanel(page) {
  const panel = document.getElementById('tag-panel');
  const tagsContainer = document.getElementById('tag-list-current');
  const suggestContainer = document.getElementById('tag-list-suggest');

  tagsContainer.innerHTML = '';
  (page.tags || []).forEach(tag => {
    const pill = document.createElement('span');
    pill.className = 'tag-pill removable';
    pill.innerHTML = `${escapeHtmlGlobal(tag)} <button class="tag-remove" data-tag="${escapeHtmlGlobal(tag)}" title="Remove">×</button>`;
    pill.querySelector('.tag-remove').addEventListener('click', () => {
      removeTagFromPage(page.id, tag);
      const updated = getPage(page.id);
      if (updated) renderTagPanel(updated);
      if (window.SidebarModule) window.SidebarModule.render();
    });
    tagsContainer.appendChild(pill);
  });

  suggestContainer.innerHTML = '';
  const existing = new Set(page.tags || []);
  getAllTags().filter(t => !existing.has(t)).forEach(tag => {
    const pill = document.createElement('button');
    pill.className = 'tag-pill suggest';
    pill.textContent = '#' + tag;
    pill.addEventListener('click', () => {
      addTagToPage(page.id, tag);
      const updated = getPage(page.id);
      if (updated) renderTagPanel(updated);
      if (window.SidebarModule) window.SidebarModule.render();
    });
    suggestContainer.appendChild(pill);
  });
}

// ── Initialize App ───────────────────────────────────────────
async function initApp() {
  await loadData();

  applyTheme(AppState.settings.theme);

  if (AppState.settings.sidebarWidth) {
    document.getElementById('sidebar').style.width = AppState.settings.sidebarWidth + 'px';
  }

  initWindowControls();
  initSidebarResize();
  initKeyboardShortcuts();

  if (window.EditorModule) {
    window.EditorModule.init();
    AppState.editorReady = true;
  }

  if (window.SidebarModule) window.SidebarModule.init();
  if (window.SearchModule)  window.SearchModule.init();
  if (window.DiagramModule) window.DiagramModule.init();
  if (window.OutlineModule) window.OutlineModule.init();

  document.getElementById('btn-new-page').addEventListener('click', createNewPageAndNavigate);
  document.getElementById('btn-create-first').addEventListener('click', createNewPageAndNavigate);
  document.getElementById('btn-theme').addEventListener('click', toggleTheme);

  document.getElementById('btn-new-folder').addEventListener('click', () => {
    const folder = createFolder('New Folder');
    if (window.SidebarModule) window.SidebarModule.render();
    setTimeout(() => {
      if (window.SidebarModule && window.SidebarModule.startFolderRename) {
        window.SidebarModule.startFolderRename(folder.id);
      }
    }, 100);
  });

  document.getElementById('btn-trash').addEventListener('click', () => {
    AppState.activePage = null;
    if (window.SidebarModule) window.SidebarModule.setActive(null);
    showView('trash');
  });

  const btnGraph = document.getElementById('btn-graph-view');
  if (btnGraph) {
    btnGraph.addEventListener('click', () => {
      AppState.activePage = null;
      if (window.SidebarModule) window.SidebarModule.setActive(null);
      showView('graph');
    });
  }

  const btnCloseGraph = document.getElementById('btn-close-graph');
  if (btnCloseGraph) {
    btnCloseGraph.addEventListener('click', () => {
      if (AppState.pages.length > 0) navigateToPage(AppState.pages[0].id);
      else showView('empty');
    });
  }

  document.getElementById('btn-empty-trash').addEventListener('click', () => {
    emptyTrash();
    renderTrashView();
  });

  document.getElementById('btn-search').addEventListener('click', () => {
    if (window.SearchModule) window.SearchModule.open();
  });

  // Import Markdown
  const btnImportMd = document.getElementById('btn-import-md');
  if (btnImportMd) {
    btnImportMd.addEventListener('click', async () => {
      try {
        const mdData = await window.api.importMarkdown();
        if (mdData) {
          const html = window.marked.parse(mdData.content);
          const page = createPage('📄', mdData.title);
          // Insert HTML as Quill Delta
          const tempQuill = new Quill(document.createElement('div'));
          const delta = tempQuill.clipboard.convert({ html: html });
          page.content = JSON.stringify(delta);
          if (window.SidebarModule) window.SidebarModule.render();
          navigateToPage(page.id);
          showToast('Imported Markdown file');
        }
      } catch (err) {
        showToast('Import failed: ' + err.message, true);
      }
    });
  }

  // Daily Notes
  document.getElementById('btn-daily-note').addEventListener('click', () => {
    const today = new Date().toISOString().split('T')[0];
    const existing = AppState.pages.find(p => p.title === today);
    if (existing) {
      navigateToPage(existing.id);
    } else {
      const page = createPage('📅', today);
      if (window.SidebarModule) window.SidebarModule.render();
      navigateToPage(page.id);
      showToast(`Created Daily Note for ${today}`);
    }
  });

  // Templates
  document.getElementById('btn-templates').addEventListener('click', () => {
    document.getElementById('templates-overlay').classList.remove('hidden');
    refreshIcons();
  });

  document.getElementById('btn-close-templates').addEventListener('click', () => {
    document.getElementById('templates-overlay').classList.add('hidden');
  });

  document.querySelectorAll('.template-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.template;
      document.getElementById('templates-overlay').classList.add('hidden');
      createFromTemplate(type);
    });
  });

  document.getElementById('btn-export-backup').addEventListener('click', exportOfflineBackup);
  document.getElementById('btn-import-backup').addEventListener('click', importOfflineBackup);

  document.getElementById('page-icon-btn').addEventListener('click', (e) => {
    if (!AppState.activePage) return;
    openEmojiPicker(e.currentTarget, (emoji) => {
      updatePage(AppState.activePage, { icon: emoji });
      document.getElementById('page-icon-display').textContent = emoji;
      if (window.SidebarModule) window.SidebarModule.render();
    });
  });

  document.getElementById('btn-bookmark-page').addEventListener('click', () => {
    if (!AppState.activePage) return;
    toggleBookmark(AppState.activePage);
  });

  document.getElementById('btn-toggle-outline').addEventListener('click', () => {
    if (window.OutlineModule) window.OutlineModule.toggle();
  });

  document.getElementById('btn-tags').addEventListener('click', () => {
    if (!AppState.activePage) return;
    const panel = document.getElementById('tag-panel');
    if (panel.classList.contains('hidden')) {
      openTagPanel(AppState.activePage);
    } else {
      panel.classList.add('hidden');
    }
  });

  document.getElementById('tag-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = e.target.value.trim();
      if (val && AppState.activePage) {
        addTagToPage(AppState.activePage, val);
        e.target.value = '';
        const page = getPage(AppState.activePage);
        if (page) renderTagPanel(page);
        if (window.SidebarModule) window.SidebarModule.render();
      }
    }
  });

  document.addEventListener('click', (e) => {
    const panel = document.getElementById('tag-panel');
    const btn   = document.getElementById('btn-tags');
    if (panel && !panel.classList.contains('hidden') &&
        !panel.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
      panel.classList.add('hidden');
    }
  });

  showView('empty');

  if (AppState.pages.length > 0) {
    navigateToPage(AppState.pages[0].id);
  }

  refreshIcons();
}

// ── Templates Logic ──────────────────────────────────────────
function createFromTemplate(type) {
  let title = '';
  let icon = '📄';
  let delta = [];

  if (type === 'blank') {
    title = 'Untitled';
    icon = '📄';
  } else if (type === 'meeting') {
    title = 'Meeting Notes - ' + new Date().toLocaleDateString();
    icon = '👥';
    delta = [
      { insert: 'Meeting Agenda\n', attributes: { header: 2 } },
      { insert: '\nAttendees: \n\n', attributes: {} },
      { insert: 'Action Items\n', attributes: { header: 2 } },
      { insert: '\n', attributes: { list: 'check' } }
    ];
  } else if (type === 'journal') {
    title = 'Journal - ' + new Date().toLocaleDateString();
    icon = '📓';
    delta = [
      { insert: 'Daily Reflections\n', attributes: { header: 2 } },
      { insert: '\nWhat went well today?\n\n', attributes: {} },
      { insert: 'What could be improved?\n\n', attributes: {} },
    ];
  } else if (type === 'bug') {
    title = 'Bug Report: ';
    icon = '🐛';
    delta = [
      { insert: 'Description\n', attributes: { header: 2 } },
      { insert: '\nSteps to Reproduce\n', attributes: { header: 2 } },
      { insert: '1. \n2. \n3. \n\n', attributes: {} },
      { insert: 'Expected Behavior\n', attributes: { header: 2 } },
      { insert: '\nActual Behavior\n', attributes: { header: 2 } },
      { insert: '\n' }
    ];
  }

  const page = createPage(icon, title);
  page.content = JSON.stringify(delta);
  
  if (window.SidebarModule) window.SidebarModule.render();
  navigateToPage(page.id);
  showToast(`Created page from ${type} template!`);
}

// ── Export / Import Logic ────────────────────────────────────
async function exportToMarkdown(pageId) {
  const page = getPage(pageId);
  if (!page || !window.TurndownService) return;
  
  let html = '';
  if (page.content) {
    try {
      const delta = JSON.parse(page.content);
      const tempQuill = new Quill(document.createElement('div'));
      tempQuill.setContents(delta);
      html = tempQuill.getSemanticHTML();
    } catch {
      html = page.content;
    }
  }
  
  const turndownService = new window.TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  const mdContent = turndownService.turndown(html);
  
  try {
    const success = await window.api.exportMarkdown({ content: mdContent, defaultTitle: page.title });
    if (success) showToast('Exported to Markdown');
  } catch (err) {
    showToast('Export failed: ' + err.message, true);
  }
}

async function exportToPdf(pageId) {
  const page = getPage(pageId);
  if (!page) return;

  // We load the page so it's fully rendered before export
  if (AppState.activePage !== pageId) {
    navigateToPage(pageId);
  }
  
  // Wait a bit for images/diagrams to render
  setTimeout(async () => {
    try {
      const success = await window.api.exportPdf({ defaultTitle: page.title });
      if (success) showToast('Exported to PDF');
    } catch (err) {
      showToast('Export failed: ' + err.message, true);
    }
  }, 1000);
}

// ── Knowledge Graph Logic ────────────────────────────────────
function renderGraphView() {
  const container = document.getElementById('graph-container');
  if (!container || !window.vis) return;

  const nodes = new vis.DataSet();
  const edges = new vis.DataSet();

  // Create nodes
  AppState.pages.forEach(p => {
    nodes.add({
      id: p.id,
      label: p.title,
      shape: 'box',
      color: {
        background: 'var(--bg-elevated)',
        border: 'var(--border)',
        highlight: { background: 'var(--accent-dim)', border: 'var(--accent)' }
      },
      font: { color: 'var(--text-primary)', face: 'var(--font)', size: 14 }
    });
  });

  // Extract edges by parsing content for [[Page Name]]
  const linkRegex = /\[\[(.*?)\]\]/g;
  AppState.pages.forEach(p => {
    if (!p.content) return;
    try {
      const delta = JSON.parse(p.content);
      let fullText = '';
      delta.forEach(op => { if (typeof op.insert === 'string') fullText += op.insert; });
      
      let match;
      while ((match = linkRegex.exec(fullText)) !== null) {
        const targetTitle = match[1].trim();
        const targetPage = AppState.pages.find(tp => tp.title.toLowerCase() === targetTitle.toLowerCase());
        if (targetPage && targetPage.id !== p.id) {
          edges.add({
            from: p.id,
            to: targetPage.id,
            arrows: 'to',
            color: 'var(--accent)',
            smooth: { type: 'continuous' }
          });
        }
      }
    } catch (e) {
      // ignore
    }
  });

  const data = { nodes, edges };
  const options = {
    physics: {
      forceAtlas2Based: { gravitationalConstant: -50, centralGravity: 0.01, springLength: 100, springConstant: 0.08 },
      maxVelocity: 50,
      solver: 'forceAtlas2Based',
      timestep: 0.35,
      stabilization: { iterations: 150 }
    },
    interaction: { hover: true, tooltipDelay: 200 }
  };

  const network = new vis.Network(container, data, options);
  
  network.on('doubleClick', (params) => {
    if (params.nodes.length > 0) {
      navigateToPage(params.nodes[0]);
    }
  });
}

// ── Exports ──────────────────────────────────────────────────
window.App = {
  state: AppState,
  createPage,
  createPageInFolder,
  getPage,
  updatePage,
  deletePage,
  duplicatePage,
  restorePage,
  permanentlyDeletePage,
  emptyTrash,
  navigateToPage,
  showView,
  createNewPageAndNavigate,
  openEmojiPicker,
  renderTrashView,
  persistPages,
  toggleBookmark,
  updateBookmarkBtn,
  exportToMarkdown,
  exportToPdf,
  escapeHtml: escapeHtmlGlobal,
  refreshIcons,
  // Folder API
  createFolder,
  renameFolderById,
  updateFolderIcon,
  deleteFolder,
  movePageToFolder,
  openMoveFolderDialog,
  // Tag API
  addTagToPage,
  removeTagFromPage,
  getAllTags,
  openTagPanel,
  renderTagPanel,
  // Backup API
  exportOfflineBackup,
  importOfflineBackup,
  showToast,
};

document.addEventListener('DOMContentLoaded', initApp);
