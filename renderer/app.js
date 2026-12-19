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
  folders: [],           // [{ id, name, icon, parentId, color, sortMode, defaultTemplate, archived, locked }]
  stickyNotes: [],       // [{ id, title, content, color, pinned, floating, x, y, ... }]
  customTemplates: [],   // [{ id, name, icon, content }]
  snapshots: {},         // { [pageId]: [{ id, title, content, createdAt }] }
  calendarPlans: [],     // [{ id, date, title, notes, kind, category, priority, time, completed, linkedPageId, createdAt, updatedAt }]
  openTabs: [],
  splitPageId: null,
  activeFolderOverview: null,
  unlockedFolders: new Set(),
  settings: { theme: 'dark', sidebarWidth: 304, workspaceSort: 'manual' },
  activePage: null,
  activeView: 'empty',
  editorReady: false,
  collapsedFolders: new Set(),
};

const refreshIcons       = (...args) => AppUtils.refreshIcons(...args);
const generateId         = (...args) => AppUtils.generateId(...args);
const debounce           = (...args) => AppUtils.debounce(...args);
const extractPlainText   = (...args) => AppUtils.extractPlainText(...args);
const getLocalDateString = (...args) => AppUtils.getLocalDateString(...args);
const showToast          = (...args) => AppUtils.showToast(...args);
const escapeHtmlGlobal   = (...args) => AppUtils.escapeHtml(...args);

function persistCollapsedFolders() {
  AppState.settings.collapsedFolders = [...AppState.collapsedFolders];
  persistSettings();
}

async function flushAllSaves() {
  if (AppState.activePage && window.EditorModule) {
    window.EditorModule.saveCurrent();
  }
  await Promise.all([
    StorageClient.savePages(AppState.pages),
    StorageClient.saveFolders(AppState.folders),
    StorageClient.saveStickyNotes(AppState.stickyNotes),
    StorageClient.saveTemplates(AppState.customTemplates),
    StorageClient.saveSnapshots(AppState.snapshots),
    StorageClient.saveCalendarPlans(AppState.calendarPlans),
    StorageClient.saveTrash(AppState.trash),
    StorageClient.saveSettings(AppState.settings),
  ]);
}

// ── Storage Helpers ──────────────────────────────────────────
async function loadData() {
  const [pages, trash, settings, folders, stickyNotes, customTemplates, snapshots, calendarPlans] = await Promise.all([
    StorageClient.getPages(),
    StorageClient.getTrash(),
    StorageClient.getSettings(),
    StorageClient.getFolders(),
    StorageClient.getStickyNotes(),
    StorageClient.getTemplates(),
    StorageClient.getSnapshots(),
    StorageClient.getCalendarPlans(),
  ]);
  AppState.pages           = pages           || [];
  AppState.trash           = trash           || [];
  AppState.folders         = folders         || [];
  AppState.stickyNotes     = stickyNotes     || [];
  AppState.customTemplates = customTemplates || [];
  AppState.snapshots       = snapshots       || {};
  AppState.calendarPlans   = calendarPlans   || [];
  AppState.settings        = settings        || { theme: 'dark', sidebarWidth: 260, workspaceSort: 'manual' };
  AppState.collapsedFolders = new Set(Array.isArray(AppState.settings.collapsedFolders) ? AppState.settings.collapsedFolders : []);
}

const persistPages = debounce(async () => {
  await StorageClient.savePages(AppState.pages);
}, 300);

const persistTrash = debounce(async () => {
  await StorageClient.saveTrash(AppState.trash);
}, 300);

const persistSettings = debounce(async () => {
  await StorageClient.saveSettings(AppState.settings);
}, 500);

const persistFolders = debounce(async () => {
  await StorageClient.saveFolders(AppState.folders);
}, 300);

const persistStickyNotes = debounce(async () => {
  await StorageClient.saveStickyNotes(AppState.stickyNotes);
}, 250);

const persistCalendarPlans = debounce(async () => {
  await StorageClient.saveCalendarPlans(AppState.calendarPlans);
}, 250);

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
  const folder = AppState.folders.find(f => f.id === folderId);
  if (folder && folder.defaultTemplate) {
    const customTpl = (AppState.customTemplates || []).find(t => t.id === folder.defaultTemplate);
    if (customTpl) {
      const page = createPage(customTpl.icon || '📄', customTpl.name || '', folderId);
      updatePage(page.id, { content: customTpl.content || '' });
      if (window.SidebarModule) window.SidebarModule.render();
      navigateToPage(page.id);
      return page;
    }
    const created = createFromTemplate(folder.defaultTemplate, folderId);
    if (created) return created;
  }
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



function updateTrashBadge() {
  const badge = document.getElementById('trash-count-badge');
  if (!badge) return;
  const count = AppState.trash.length;
  badge.textContent = String(count);
  badge.classList.toggle('hidden', count === 0);
}

function updateBreadcrumb(page) {
  const folderEl = document.getElementById('breadcrumb-folder');
  const sepEl    = document.getElementById('breadcrumb-sep');
  const titleEl  = document.getElementById('breadcrumb-title');
  if (!titleEl) return;

  if (!page) {
    if (folderEl) folderEl.classList.add('hidden');
    if (sepEl) sepEl.classList.add('hidden');
    titleEl.textContent = 'Untitled';
    return;
  }

  const folder = page.folderId ? AppState.folders.find(f => f.id === page.folderId) : null;
  if (folder && folderEl && sepEl) {
    folderEl.textContent = `${folder.icon || '📁'} ${folder.name}`;
    folderEl.classList.remove('hidden');
    sepEl.classList.remove('hidden');
  } else if (folderEl && sepEl) {
    folderEl.classList.add('hidden');
    sepEl.classList.add('hidden');
  }
  titleEl.textContent = page.title || 'Untitled';
}

function deletePage(id) {
  const page = getPage(id);
  if (!page) return;
  const trashEntry = { ...page, deletedAt: Date.now() };
  AppState.trash.unshift(trashEntry);
  AppState.pages = AppState.pages.filter(p => p.id !== id);
  AppState.openTabs = AppState.openTabs.filter(t => t !== id);
  window.api.savePages(AppState.pages);
  window.api.saveTrash(AppState.trash);
  updateTrashBadge();
  if (window.WorkspaceModule) {
    window.WorkspaceModule.renderTabs();
    window.WorkspaceModule.updateOpenTasksBadge();
  }
  return page;
}

function duplicatePage(id) {
  const page = getPage(id);
  if (!page) return;
  const copy = {
    ...page,
    id: generateId(),
    title: page.title ? `${page.title} (Copy)` : 'Copy',
    tags: [...(page.tags || [])],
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
  if (restored.folderId && !AppState.folders.some(f => f.id === restored.folderId)) {
    restored.folderId = null;
    restored.folderName = null;
  }
  AppState.pages.unshift(restored);
  AppState.trash = AppState.trash.filter(p => p.id !== id);
  StorageClient.savePages(AppState.pages);
  StorageClient.saveTrash(AppState.trash);
  updateTrashBadge();
  if (window.WorkspaceModule) window.WorkspaceModule.updateOpenTasksBadge();
  return restored;
}

function permanentlyDeletePage(id) {
  AppState.trash = AppState.trash.filter(p => p.id !== id);
  persistTrash();
  updateTrashBadge();
}

function emptyTrash() {
  AppState.trash = [];
  persistTrash();
  updateTrashBadge();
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
function createFolder(name, parentId = null) {
  const folder = {
    id: generateId(),
    name: name || 'New Folder',
    parentId: parentId || null,
    sortMode: 'manual',
    color: null,
    defaultTemplate: null,
    archived: false,
    locked: false,
    createdAt: Date.now(),
  };
  AppState.folders.push(folder);
  persistFolders();
  return folder;
}

function renameFolderById(folderId, newName) {
  const folder = AppState.folders.find(f => f.id === folderId);
  if (!folder) return;
  folder.name = newName;
  AppState.pages.forEach(p => { if (p.folderId === folderId) p.folderName = newName; });
  StorageClient.saveFolders(AppState.folders);
  StorageClient.savePages(AppState.pages);
  if (AppState.activePage) {
    const active = getPage(AppState.activePage);
    if (active && active.folderId === folderId) updateBreadcrumb(active);
  }
  if (window.WorkspaceModule && AppState.activeView === 'folder-overview' && AppState.activeFolderOverview === folderId) {
    window.WorkspaceModule.renderFolderOverview(folderId);
  }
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
  AppState.folders.forEach(f => { if (f.parentId === folderId) f.parentId = null; });
  AppState.pages.forEach(p => { if (p.folderId === folderId) { p.folderId = null; p.folderName = null; } });
  StorageClient.saveFolders(AppState.folders);
  StorageClient.savePages(AppState.pages);

  if (AppState.activePage) {
    const active = getPage(AppState.activePage);
    if (active) updateBreadcrumb(active);
  }
  if (AppState.activeView === 'folder-overview' && AppState.activeFolderOverview === folderId) {
    AppState.activeFolderOverview = null;
    showView('empty');
  }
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
  if (AppState.activePage === pageId) updateBreadcrumb(getPage(pageId));
  if (window.SidebarModule) window.SidebarModule.render();
}

function reorderFolders(sourceFolderId, targetFolderId, position = 'before') {
  if (!sourceFolderId || sourceFolderId === targetFolderId) return;
  const sourceIdx = AppState.folders.findIndex(f => f.id === sourceFolderId);
  if (sourceIdx === -1) return;

  const [moved] = AppState.folders.splice(sourceIdx, 1);

  if (!targetFolderId || position === 'end') {
    AppState.folders.push(moved);
  } else {
    const targetIdx = AppState.folders.findIndex(f => f.id === targetFolderId);
    if (targetIdx === -1) {
      AppState.folders.push(moved);
    } else {
      const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
      AppState.folders.splice(insertIdx, 0, moved);
    }
  }

  window.api.saveFolders(AppState.folders);
  if (window.SidebarModule) window.SidebarModule.render();
}

function reorderPage(sourcePageId, targetPageId, position = 'before') {
  if (!sourcePageId || sourcePageId === targetPageId) return;
  const sourceIdx = AppState.pages.findIndex(p => p.id === sourcePageId);
  if (sourceIdx === -1) return;

  const targetPage = getPage(targetPageId);
  if (!targetPage) return;

  const [moved] = AppState.pages.splice(sourceIdx, 1);
  const folder = targetPage.folderId ? AppState.folders.find(f => f.id === targetPage.folderId) : null;
  moved.folderId = folder ? folder.id : null;
  moved.folderName = folder ? folder.name : null;
  moved.updatedAt = Date.now();

  const targetIdx = AppState.pages.findIndex(p => p.id === targetPageId);
  if (targetIdx === -1) {
    AppState.pages.push(moved);
  } else {
    const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
    AppState.pages.splice(insertIdx, 0, moved);
  }

  // Ensure manual drag order is visible if target folder/workspace was auto-sorted
  if (folder) {
    if (folder.sortMode && folder.sortMode !== 'manual') {
      folder.sortMode = 'manual';
      StorageClient.saveFolders(AppState.folders);
      showToast(`"${folder.name}" sort switched to Manual`);
    }
  } else if (AppState.settings.workspaceSort && AppState.settings.workspaceSort !== 'manual') {
    AppState.settings.workspaceSort = 'manual';
    persistSettings();
    const sortLabelEl = document.getElementById('workspace-sort-label');
    if (sortLabelEl) sortLabelEl.textContent = 'Manual';
    showToast('Workspace sort switched to Manual');
  }

  StorageClient.savePages(AppState.pages);
  if (AppState.activePage === sourcePageId) updateBreadcrumb(moved);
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

// ── Offline Backup Export & Import (delegated to BackupService) ──
async function exportOfflineBackup() {
  return BackupService.exportOfflineBackup(AppState);
}

async function importOfflineBackup() {
  return BackupService.importOfflineBackup(applyImportData);
}

async function applyImportData(backupData, mode) {
  if (mode === 'replace') {
    AppState.pages           = backupData.pages           || [];
    AppState.folders         = backupData.folders         || [];
    AppState.stickyNotes     = backupData.stickyNotes     || [];
    AppState.customTemplates = backupData.customTemplates || [];
    AppState.calendarPlans   = backupData.calendarPlans   || [];
    AppState.trash           = backupData.trash           || [];
    if (backupData.settings) AppState.settings = { ...AppState.settings, ...backupData.settings };
  } else {
    const existingPageIds   = new Set(AppState.pages.map(p => p.id));
    const existingFolderIds = new Set(AppState.folders.map(f => f.id));
    const existingStickyIds = new Set(AppState.stickyNotes.map(n => n.id));
    const existingTplIds    = new Set(AppState.customTemplates.map(t => t.id));

    (backupData.folders || []).forEach(f => {
      if (!existingFolderIds.has(f.id)) AppState.folders.push(f);
    });
    (backupData.pages || []).forEach(p => {
      if (!existingPageIds.has(p.id)) AppState.pages.push(p);
    });
    (backupData.stickyNotes || []).forEach(n => {
      if (!existingStickyIds.has(n.id)) AppState.stickyNotes.push(n);
    });
    (backupData.customTemplates || []).forEach(t => {
      if (!existingTplIds.has(t.id)) AppState.customTemplates.push(t);
    });
    const existingPlanIds = new Set(AppState.calendarPlans.map(p => p.id));
    (backupData.calendarPlans || []).forEach(p => {
      if (!existingPlanIds.has(p.id)) AppState.calendarPlans.push(p);
    });
    (backupData.trash || []).forEach(t => {
      if (!AppState.trash.some(existing => existing.id === t.id)) AppState.trash.push(t);
    });
  }

  await window.api.savePages(AppState.pages);
  await window.api.saveFolders(AppState.folders);
  await window.api.saveStickyNotes(AppState.stickyNotes);
  await window.api.saveTemplates(AppState.customTemplates);
  await StorageClient.saveCalendarPlans(AppState.calendarPlans);
  await window.api.saveTrash(AppState.trash);
  await window.api.saveSettings(AppState.settings);

  if (window.SidebarModule)     window.SidebarModule.render();
  if (window.StickyNotesModule) window.StickyNotesModule.render();
  if (window.WorkspaceModule) {
    window.WorkspaceModule.renderCustomTemplates();
    window.WorkspaceModule.updateOpenTasksBadge();
  }
  if (window.CalendarModule) {
    window.CalendarModule.render();
    window.CalendarModule.updateCalendarBadge();
  }
  updateTrashBadge();

  if (AppState.pages.length > 0) {
    navigateToPage(AppState.pages[0].id);
  } else {
    showView('empty');
  }

  showToast(`Backup restored successfully (${mode} mode)! 🎉`);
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
  const emptyState     = document.getElementById('empty-state');
  const editorArea     = document.getElementById('editor-area');
  const trashView      = document.getElementById('trash-view');
  const graphView      = document.getElementById('graph-view');
  const folderOverview = document.getElementById('folder-overview');
  const smartView      = document.getElementById('smart-view');
  const tasksView      = document.getElementById('tasks-view');
  const calendarView   = document.getElementById('calendar-view');

  emptyState.classList.add('hidden');
  editorArea.classList.add('hidden');
  trashView.classList.add('hidden');
  if (graphView)      graphView.classList.add('hidden');
  if (folderOverview) folderOverview.classList.add('hidden');
  if (smartView)      smartView.classList.add('hidden');
  if (tasksView)      tasksView.classList.add('hidden');
  if (calendarView)   calendarView.classList.add('hidden');

  const btnSmartTasks = document.getElementById('btn-smart-tasks');
  const btnSmartViews = document.getElementById('btn-smart-views');
  const btnCalendar   = document.getElementById('btn-calendar-view');
  const btnHomeView   = document.getElementById('btn-home-view');
  const btnGraphView  = document.getElementById('btn-graph-view');
  const btnTrashView  = document.getElementById('btn-trash');
  if (btnSmartTasks) btnSmartTasks.classList.toggle('active', view === 'tasks-view');
  if (btnSmartViews) btnSmartViews.classList.toggle('active', view === 'smart-view');
  if (btnCalendar)   btnCalendar.classList.toggle('active', view === 'calendar-view');
  if (btnHomeView)   btnHomeView.classList.toggle('active', view === 'empty');
  if (btnGraphView)  btnGraphView.classList.toggle('active', view === 'graph');
  if (btnTrashView)  btnTrashView.classList.toggle('active', view === 'trash');

  AppState.activeView = view;

  if (view !== 'empty' && window.StickyNotesModule && window.StickyNotesModule.closeIfBoardMode) {
    window.StickyNotesModule.closeIfBoardMode();
  }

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
  } else if (view === 'folder-overview') {
    if (folderOverview) folderOverview.classList.remove('hidden');
  } else if (view === 'smart-view') {
    if (smartView) smartView.classList.remove('hidden');
  } else if (view === 'tasks-view') {
    if (tasksView) tasksView.classList.remove('hidden');
  } else if (view === 'calendar-view') {
    if (calendarView) calendarView.classList.remove('hidden');
  } else {
    emptyState.classList.remove('hidden');
    renderHomeDashboard();
  }
}

async function navigateToPage(id) {
  const page = getPage(id);
  if (!page) return;

  let unlockedDuringNav = false;
  if (page.folderId && window.WorkspaceModule && window.WorkspaceModule.isFolderLockedNow(page.folderId)) {
    const unlocked = await window.WorkspaceModule.unlockFolderPrompt(page.folderId);
    if (!unlocked) return;
    unlockedDuringNav = true;
  }

  if (AppState.activePage && window.EditorModule) {
    window.EditorModule.saveCurrent();
  }

  AppState.activePage = id;
  AppState.settings.lastActivePage = id;
  persistSettings();
  if (window.StickyNotesModule && window.StickyNotesModule.closeIfBoardMode) {
    window.StickyNotesModule.closeIfBoardMode();
  }
  showView('editor');

  if (window.SidebarModule) {
    const pagesList = document.getElementById('pages-list');
    if (unlockedDuringNav || (pagesList && pagesList.children.length === 0 && AppState.pages.length > 0)) {
      window.SidebarModule.render();
    } else {
      window.SidebarModule.setActive(id);
    }
  }
  if (window.EditorModule && AppState.editorReady) window.EditorModule.loadPage(page);
  if (window.WorkspaceModule) {
    window.WorkspaceModule.ensureTab(id);
    window.WorkspaceModule.renderHistoryPanel(id);
  }

  const statusSelect = document.getElementById('page-status-select');
  if (statusSelect) statusSelect.value = page.status || '';

  const tagPanel = document.getElementById('tag-panel');
  if (tagPanel && !tagPanel.classList.contains('hidden')) {
    openTagPanel(id);
  }

  updateBreadcrumb(page);
  updateBookmarkBtn(page.bookmarked || false);
}

// ── Theme & Accent Palettes ──────────────────────────────────
const ACCENT_THEMES = ['indigo', 'violet', 'cyan', 'emerald', 'amber', 'rose'];

function applyAccent(accent) {
  const safeAccent = ACCENT_THEMES.includes(accent) ? accent : 'indigo';
  if (document.body && document.body.dataset) {
    document.body.dataset.accent = safeAccent;
  } else if (document.body && document.body.setAttribute) {
    document.body.setAttribute('data-accent', safeAccent);
  }
  AppState.settings.accent = safeAccent;
  persistSettings();

  document.querySelectorAll('.accent-swatch').forEach(btn => {
    const isMatch = btn.dataset && btn.dataset.accent === safeAccent;
    btn.classList.toggle('active', isMatch);
  });
}

function formatRelativeTime(timestamp) {
  if (!timestamp) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatPlanDateLabel(dateStr, todayStr) {
  if (!dateStr) return '';
  if (dateStr === todayStr) return 'Today';
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const tom = new Date(ty, tm - 1, td + 1);
  const tomStr = getLocalDateString(tom);
  if (dateStr === tomStr) return 'Tomorrow';
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function renderHomeDashboard() {
  const greetingEl = document.getElementById('home-greeting');
  const dateSubEl = document.getElementById('home-date-sub');
  const statsGrid = document.getElementById('home-stats-grid');
  const recentList = document.getElementById('home-recent-list');
  const plansList = document.getElementById('home-plans-list');
  const heatmapGrid = document.getElementById('home-heatmap-grid');
  if (!statsGrid && !recentList && !plansList && !heatmapGrid) return;

  const now = new Date();
  const hour = now.getHours();
  const salutation = hour < 12 ? 'Good morning' : (hour < 18 ? 'Good afternoon' : 'Good evening');
  const dateLabel = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const todayStr = getLocalDateString(now);

  if (greetingEl) greetingEl.textContent = salutation;
  if (dateSubEl) dateSubEl.textContent = `${dateLabel} · Everything stays private and offline in Cairn.`;

  const isLocked = (folderId) => Boolean(folderId && window.WorkspaceModule && window.WorkspaceModule.isFolderLockedNow(folderId));
  const unlockedPages = (AppState.pages || []).filter(p => !isLocked(p.folderId));

  // Count open checklist tasks across unlocked pages
  let openTaskCount = 0;
  unlockedPages.forEach(p => {
    if (!p.content || typeof p.content !== 'string' || !p.content.includes('"list":"unchecked"')) return;
    try {
      const parsed = JSON.parse(p.content);
      const ops = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.ops) ? parsed.ops : []);
      ops.forEach(op => {
        if (op && op.attributes && op.attributes.list === 'unchecked') openTaskCount++;
      });
    } catch (_) {}
  });

  const upcomingPlans = (AppState.calendarPlans || [])
    .filter(plan => {
      if (!plan) return false;
      const endDate = plan.endDate || plan.date || '';
      return endDate >= todayStr && !plan.completed;
    })
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '99:99').localeCompare(b.time || '99:99'));

  if (statsGrid) {
    statsGrid.innerHTML = '';
    const stats = [
      { label: 'Pages', value: unlockedPages.length, icon: 'file-text', action: () => window.WorkspaceModule && window.WorkspaceModule.openSmartView('recent') },
      { label: 'Notebooks', value: (AppState.folders || []).filter(f => !f.archived).length, icon: 'folder', action: () => window.WorkspaceModule && window.WorkspaceModule.openSmartView('unfiled') },
      { label: 'Action Items', value: openTaskCount, icon: 'check-circle-2', action: () => window.WorkspaceModule && window.WorkspaceModule.openTasksView() },
      { label: 'Sticky Notes', value: (AppState.stickyNotes || []).length, icon: 'sticky-note', action: () => window.StickyNotesModule && window.StickyNotesModule.openPanel() },
      { label: 'Upcoming Plans', value: upcomingPlans.length, icon: 'calendar', action: () => window.CalendarModule && window.CalendarModule.open() },
    ];
    stats.forEach(stat => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'home-stat-card';
      card.innerHTML = `
        <div class="home-stat-top"><span>${escapeHtmlGlobal(stat.label)}</span><i data-lucide="${stat.icon}"></i></div>
        <div class="home-stat-value">${stat.value}</div>
      `;
      card.addEventListener('click', stat.action);
      statsGrid.appendChild(card);
    });
  }

  if (recentList) {
    recentList.innerHTML = '';
    const recentPages = [...unlockedPages]
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 4);

    if (recentPages.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'home-empty-hint';
      empty.textContent = 'No pages yet — click New Page below to start writing.';
      recentList.appendChild(empty);
    } else {
      recentPages.forEach(p => {
        const folder = p.folderId ? (AppState.folders || []).find(f => f.id === p.folderId) : null;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'home-list-item';
        btn.innerHTML = `
          <span class="home-item-icon">${escapeHtmlGlobal(p.icon || '📄')}</span>
          <div class="home-item-body">
            <span class="home-item-title">${escapeHtmlGlobal(p.title || 'Untitled')}</span>
            <span class="home-item-meta">${escapeHtmlGlobal(folder ? `${folder.icon || '📁'} ${folder.name}` : 'Workspace')}</span>
          </div>
          <span class="home-item-time">${escapeHtmlGlobal(formatRelativeTime(p.updatedAt))}</span>
        `;
        btn.addEventListener('click', () => navigateToPage(p.id));
        recentList.appendChild(btn);
      });
    }
  }

  if (plansList) {
    plansList.innerHTML = '';
    const shownPlans = upcomingPlans.slice(0, 4);
    if (shownPlans.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'home-empty-hint';
      empty.textContent = 'All clear ahead — schedule goals or milestones in Calendar.';
      plansList.appendChild(empty);
    } else {
      shownPlans.forEach(plan => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'home-list-item';
        const metaParts = [plan.category || plan.kind || 'Plan'];
        if (plan.time) metaParts.push(plan.time);
        btn.innerHTML = `
          <span class="home-plan-dot ${plan.completed ? 'completed' : ''}"></span>
          <div class="home-item-body">
            <span class="home-item-title">${escapeHtmlGlobal(plan.title || 'Untitled plan')}</span>
            <span class="home-item-meta">${escapeHtmlGlobal(metaParts.join(' · '))}</span>
          </div>
          <span class="home-item-pill">${escapeHtmlGlobal(formatPlanDateLabel(plan.date, todayStr))}</span>
        `;
        btn.addEventListener('click', () => {
          if (window.CalendarModule && window.CalendarModule.open) window.CalendarModule.open();
        });
        plansList.appendChild(btn);
      });
    }
  }

  // Writing Momentum Heatmap & Streak Tracker (14 weeks = 98 days)
  const momentumPills = document.getElementById('home-momentum-pills');
  if (heatmapGrid || momentumPills) {
    const dayCounts = {};
    const addDay = (dateKey, amount = 1) => {
      if (!dateKey) return;
      dayCounts[dateKey] = (dayCounts[dateKey] || 0) + amount;
    };

    let totalWords = 0;
    unlockedPages.forEach(p => {
      if (p.createdAt) addDay(getLocalDateString(new Date(p.createdAt)), 1);
      if (p.updatedAt) addDay(getLocalDateString(new Date(p.updatedAt)), 1);
      const plain = extractPlainText(p.content || '').trim();
      if (plain.length > 0) totalWords += plain.split(/\s+/).filter(Boolean).length;
    });

    Object.values(AppState.snapshots || {}).forEach(snaps => {
      if (!Array.isArray(snaps)) return;
      snaps.forEach(s => {
        if (s && s.createdAt) addDay(getLocalDateString(new Date(s.createdAt)), 1);
      });
    });

    (AppState.calendarPlans || []).forEach(plan => {
      if (plan && plan.completed && plan.date) addDay(plan.date, 2);
    });

    const flowStats = (AppState.settings && AppState.settings.flowStats) || { totalSessions: 0, totalMinutes: 0, byDate: {} };
    Object.entries(flowStats.byDate || {}).forEach(([dk, count]) => {
      addDay(dk, Math.max(1, Number(count) || 0) * 2);
    });

    // Calculate current streak (consecutive days ending today or yesterday)
    let streak = 0;
    const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!dayCounts[getLocalDateString(cursor)]) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (dayCounts[getLocalDateString(cursor)] > 0 && streak < 365) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    if (momentumPills) {
      momentumPills.innerHTML = `
        <span class="hm-stat-pill"><i data-lucide="flame"></i><strong>${streak}d</strong> streak</span>
        <span class="hm-stat-pill"><i data-lucide="book-open"></i><strong>${totalWords.toLocaleString()}</strong> words</span>
        <span class="hm-stat-pill"><i data-lucide="zap"></i><strong>${flowStats.totalSessions || 0}</strong> focus</span>
      `;
    }

    if (heatmapGrid) {
      heatmapGrid.innerHTML = '';
      const totalDays = 98; // 14 columns x 7 rows
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (totalDays - 1));
      for (let i = 0; i < totalDays; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const dk = getLocalDateString(d);
        const count = dayCounts[dk] || 0;
        const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4;
        const cell = document.createElement('span');
        cell.className = `hm-cell hm-l${level}`;
        const label = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        cell.title = count === 0 ? `${label}: No activity` : `${label}: ${count} activity point${count === 1 ? '' : 's'}`;
        if (dk === todayStr) cell.classList.add('hm-today');
        heatmapGrid.appendChild(cell);
      }
    }
  }

  refreshIcons();
}

function applyTheme(theme) {
  document.body.classList.remove('theme-dark', 'theme-light');
  document.body.classList.add(`theme-${theme}`);
  AppState.settings.theme = theme;
  persistSettings();

  const themeBtn = document.getElementById('btn-theme');
  const topThemeBtn = document.getElementById('btn-topbar-theme');

  if (themeBtn) {
    const icon = themeBtn.querySelector('i');
    const label = themeBtn.querySelector('span');
    if (theme === 'dark') {
      if (icon) icon.setAttribute('data-lucide', 'moon');
      if (label) label.textContent = 'Dark';
    } else {
      if (icon) icon.setAttribute('data-lucide', 'sun');
      if (label) label.textContent = 'Light';
    }
  }

  if (topThemeBtn) {
    const topIcon = topThemeBtn.querySelector('i');
    if (topIcon) topIcon.setAttribute('data-lucide', theme === 'dark' ? 'moon' : 'sun');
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
    const deletedDate = page.deletedAt ? new Date(page.deletedAt).toLocaleDateString() : '';
    const metaParts = [];
    if (page.folderName) metaParts.push(`From ${page.folderName}`);
    if (deletedDate) metaParts.push(`Deleted ${deletedDate}`);
    const metaHtml = metaParts.length > 0
      ? `<span class="trash-item-meta">${escapeHtmlGlobal(metaParts.join(' · '))}</span>`
      : '';

    li.innerHTML = `
      <div class="trash-item-info">
        <span class="trash-item-icon">${escapeHtmlGlobal(page.icon || '📄')}</span>
        <div class="trash-item-text">
          <span>${escapeHtmlGlobal(page.title || 'Untitled')}</span>
          ${metaHtml}
        </div>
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

// ── Window Controls ──────────────────────────────────────────
function initWindowControls() {
  document.getElementById('btn-minimize').addEventListener('click', () => window.api.windowMinimize());
  document.getElementById('btn-maximize').addEventListener('click', () => window.api.windowMaximize());
  document.getElementById('btn-close').addEventListener('click', () => window.api.windowClose());

  window.api.onWindowStateChanged((state) => {
    const icon = document.querySelector('#btn-maximize i');
    if (icon) {
      if (state === 'maximized') icon.setAttribute('data-lucide', 'minimize-2');
      else icon.setAttribute('data-lucide', 'maximize-2');
      refreshIcons();
    }
  });

  if (window.api.onBeforeClose) {
    window.api.onBeforeClose(async () => {
      try {
        await flushAllSaves();
      } catch (_) {}
      if (window.api.readyToClose) window.api.readyToClose();
    });
  }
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

function openShortcutsModal() {
  const overlay = document.getElementById('shortcuts-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    refreshIcons();
  }
}

function closeShortcutsModal() {
  const overlay = document.getElementById('shortcuts-overlay');
  if (overlay) overlay.classList.add('hidden');
}

function toggleFocusMode() {
  document.body.classList.toggle('focus-mode');
  const btnFocusMode = document.getElementById('btn-focus-mode');
  if (btnFocusMode) {
    const icon = btnFocusMode.querySelector('i');
    if (icon) {
      icon.setAttribute('data-lucide', document.body.classList.contains('focus-mode') ? 'minimize' : 'maximize');
    }
    refreshIcons();
  }
}

function toggleSidebarVisibility() {
  document.body.classList.toggle('sidebar-collapsed');
}

// ── Keyboard Shortcuts ───────────────────────────────────────
function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 'k') {
      e.preventDefault();
      if (window.SearchModule) window.SearchModule.open();
      return;
    }
    if (mod && !e.shiftKey && !e.altKey && key === 'n') {
      e.preventDefault();
      createNewPageAndNavigate();
      return;
    }
    if (mod && e.shiftKey && key === 'n') {
      e.preventDefault();
      const btnFolder = document.getElementById('btn-new-folder');
      if (btnFolder) btnFolder.click();
      return;
    }
    if (mod && !e.shiftKey && key === 's') {
      e.preventDefault();
      flushAllSaves().then(() => showToast('All changes saved'));
      return;
    }
    if (mod && e.shiftKey && !e.altKey && key === 's') {
      e.preventDefault();
      if (window.StickyNotesModule) window.StickyNotesModule.togglePanel();
      return;
    }
    if (mod && e.altKey && key === 's') {
      e.preventDefault();
      if (window.StickyNotesModule) {
        const note = window.StickyNotesModule.createNote();
        window.StickyNotesModule.openPanel(note.id);
      }
      return;
    }
    if (mod && !e.shiftKey && key === 'd') {
      e.preventDefault();
      const btnDaily = document.getElementById('btn-daily-note');
      if (btnDaily) btnDaily.click();
      return;
    }
    if (mod && e.key === '\\') {
      e.preventDefault();
      toggleSidebarVisibility();
      return;
    }
    if (mod && e.shiftKey && key === 'f') {
      e.preventDefault();
      toggleFocusMode();
      return;
    }
    if (mod && e.shiftKey && key === 'o') {
      e.preventDefault();
      if (window.OutlineModule) window.OutlineModule.toggle();
      return;
    }
    if (mod && e.shiftKey && key === 'g') {
      e.preventDefault();
      if (AppState.activeView === 'graph') {
        if (AppState.pages.length > 0) navigateToPage(AppState.activePage || AppState.pages[0].id);
        else showView('empty');
      } else {
        AppState.activePage = null;
        if (window.SidebarModule) window.SidebarModule.setActive(null);
        showView('graph');
      }
      return;
    }
    if (mod && e.shiftKey && key === 't') {
      e.preventDefault();
      toggleTheme();
      return;
    }
    if (mod && key === 'l') {
      e.preventDefault();
      const lockBtn = document.getElementById('btn-lock-vault');
      if (lockBtn && !lockBtn.classList.contains('hidden') && window.WorkspaceModule) {
        window.WorkspaceModule.showVaultLockScreen();
      }
      return;
    }
    if (mod && e.shiftKey && !e.altKey && key === 'p') {
      e.preventDefault();
      if (window.FlowModule) window.FlowModule.togglePopover();
      return;
    }
    if ((mod && e.key === '/') || e.key === 'F1') {
      e.preventDefault();
      const sc = document.getElementById('shortcuts-overlay');
      if (sc && !sc.classList.contains('hidden')) closeShortcutsModal();
      else openShortcutsModal();
      return;
    }
    if (e.key === 'Escape') {
      const flowPop = document.getElementById('flow-popover');
      if (flowPop && !flowPop.classList.contains('hidden')) { flowPop.classList.add('hidden'); return; }
      const accentPop = document.getElementById('accent-popover');
      if (accentPop && !accentPop.classList.contains('hidden')) { accentPop.classList.add('hidden'); return; }
      const fs = document.getElementById('folder-settings-overlay');
      if (fs && !fs.classList.contains('hidden')) { fs.classList.add('hidden'); return; }
      const vs = document.getElementById('vault-settings-overlay');
      if (vs && !vs.classList.contains('hidden')) { vs.classList.add('hidden'); return; }
      const sc = document.getElementById('shortcuts-overlay');
      if (sc && !sc.classList.contains('hidden')) {
        closeShortcutsModal();
        return;
      }
      const tpl = document.getElementById('templates-overlay');
      if (tpl && !tpl.classList.contains('hidden')) {
        tpl.classList.add('hidden');
        return;
      }
      if (document.body.classList.contains('focus-mode')) {
        toggleFocusMode();
      }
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
  const estWidth = 304;
  const estHeight = 236;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - estWidth - 8);
  const top  = (rect.bottom + 4 + estHeight > window.innerHeight)
    ? Math.max(46, rect.top - estHeight - 4)
    : rect.bottom + 4;
  picker.style.top  = top + 'px';
  picker.style.left = left + 'px';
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
  applyAccent(AppState.settings.accent || 'indigo');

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

  if (window.SidebarModule)     window.SidebarModule.init();
  if (window.SearchModule)      window.SearchModule.init();
  if (window.DiagramModule)     window.DiagramModule.init();
  if (window.OutlineModule)     window.OutlineModule.init();
  if (window.StickyNotesModule) window.StickyNotesModule.init();
  if (window.WorkspaceModule)   window.WorkspaceModule.init();
  if (window.CalendarModule)    window.CalendarModule.init();
  if (window.FlowModule)        window.FlowModule.init();

  const recentLabelToggle = document.getElementById('recent-section-label');
  const recentListEl = document.getElementById('recent-list');
  if (recentLabelToggle && recentListEl) {
    recentLabelToggle.addEventListener('click', () => {
      const collapsed = recentListEl.classList.toggle('is-collapsed');
      recentLabelToggle.classList.toggle('is-collapsed', collapsed);
    });
  }

  document.getElementById('btn-new-page').addEventListener('click', createNewPageAndNavigate);
  document.getElementById('btn-create-first').addEventListener('click', createNewPageAndNavigate);
  document.getElementById('btn-theme').addEventListener('click', toggleTheme);

  const btnTopbarTheme = document.getElementById('btn-topbar-theme');
  if (btnTopbarTheme) btnTopbarTheme.addEventListener('click', toggleTheme);

  const btnTopbarSearch = document.getElementById('btn-topbar-search');
  if (btnTopbarSearch) {
    btnTopbarSearch.addEventListener('click', () => {
      if (window.SearchModule) window.SearchModule.open();
    });
  }

  const btnWelcomeDaily = document.getElementById('btn-welcome-daily');
  if (btnWelcomeDaily) {
    btnWelcomeDaily.addEventListener('click', () => document.getElementById('btn-daily-note').click());
  }

  const btnWelcomeTemplates = document.getElementById('btn-welcome-templates');
  if (btnWelcomeTemplates) {
    btnWelcomeTemplates.addEventListener('click', () => document.getElementById('btn-templates').click());
  }

  const btnWelcomeSticky = document.getElementById('btn-welcome-sticky');
  if (btnWelcomeSticky) {
    btnWelcomeSticky.addEventListener('click', () => {
      if (window.StickyNotesModule) window.StickyNotesModule.openPanel();
    });
  }

  const btnWelcomeGraph = document.getElementById('btn-welcome-graph');
  if (btnWelcomeGraph) {
    btnWelcomeGraph.addEventListener('click', () => {
      AppState.activePage = null;
      if (window.SidebarModule) window.SidebarModule.setActive(null);
      showView('graph');
    });
  }

  const btnHomeView = document.getElementById('btn-home-view');
  if (btnHomeView) {
    btnHomeView.addEventListener('click', () => {
      AppState.activePage = null;
      if (window.SidebarModule) window.SidebarModule.setActive(null);
      showView('empty');
    });
  }

  const btnHomeAllNotes = document.getElementById('btn-home-all-notes');
  if (btnHomeAllNotes) {
    btnHomeAllNotes.addEventListener('click', () => {
      if (window.WorkspaceModule) window.WorkspaceModule.openSmartView('recent');
    });
  }

  const btnHomeOpenCalendar = document.getElementById('btn-home-open-calendar');
  if (btnHomeOpenCalendar) {
    btnHomeOpenCalendar.addEventListener('click', () => {
      if (window.CalendarModule) window.CalendarModule.open();
    });
  }

  // Accent Theme Picker
  const btnTopbarAccent = document.getElementById('btn-topbar-accent');
  const accentPopover = document.getElementById('accent-popover');
  if (btnTopbarAccent && accentPopover) {
    btnTopbarAccent.addEventListener('click', (e) => {
      e.stopPropagation();
      accentPopover.classList.toggle('hidden');
    });
    document.querySelectorAll('.accent-swatch').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyAccent(btn.dataset.accent);
        accentPopover.classList.add('hidden');
      });
    });
    document.addEventListener('click', (e) => {
      if (!accentPopover.classList.contains('hidden') &&
          !accentPopover.contains(e.target) &&
          e.target !== btnTopbarAccent &&
          !btnTopbarAccent.contains(e.target)) {
        accentPopover.classList.add('hidden');
      }
    });
  }

  updateTrashBadge();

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
    if (AppState.trash.length === 0) return;
    if (confirm(`Permanently delete all ${AppState.trash.length} item(s) in Trash? This cannot be undone.`)) {
      emptyTrash();
      renderTrashView();
    }
  });

  const btnShortcuts = document.getElementById('btn-shortcuts');
  if (btnShortcuts) btnShortcuts.addEventListener('click', openShortcutsModal);
  const btnCloseShortcuts = document.getElementById('btn-close-shortcuts');
  if (btnCloseShortcuts) btnCloseShortcuts.addEventListener('click', closeShortcutsModal);
  const shortcutsOverlay = document.getElementById('shortcuts-overlay');
  if (shortcutsOverlay) {
    shortcutsOverlay.addEventListener('click', (e) => {
      if (e.target === shortcutsOverlay) closeShortcutsModal();
    });
  }

  const templatesOverlay = document.getElementById('templates-overlay');
  if (templatesOverlay) {
    templatesOverlay.addEventListener('click', (e) => {
      if (e.target === templatesOverlay) templatesOverlay.classList.add('hidden');
    });
  }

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
          updatePage(page.id, { content: JSON.stringify(delta) });
          if (window.SidebarModule) window.SidebarModule.render();
          navigateToPage(page.id);
          showToast('Imported Markdown file');
        }
      } catch (err) {
        showToast('Import failed: ' + err.message, true);
      }
    });
  }

  // Daily Notes (uses local calendar date)
  document.getElementById('btn-daily-note').addEventListener('click', () => {
    const today = getLocalDateString();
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

  const lastId = AppState.settings.lastActivePage;
  if (lastId && getPage(lastId)) {
    navigateToPage(lastId);
  } else if (AppState.pages.length > 0) {
    navigateToPage(AppState.pages[0].id);
  }

  refreshIcons();

  // Signal healthy startup & show any upgrade/recovery status notice
  try {
    if (window.StorageClient) {
      await StorageClient.notifyStartupHealthy();
      const recovery = await StorageClient.getInstallRecoveryStatus();
      const notice = recovery && recovery.notice;
      if (notice) {
        if (notice.type === 'upgrade-data-preserved') {
          showToast(`Updated to v${notice.version} — your notes and data were safely preserved.`);
        } else if (notice.type === 'data-restored') {
          showToast('Your notes and data were automatically restored from backup.');
        } else if (notice.type === 'rolled-back') {
          showToast(`Restored previous version (${notice.toVersion}) with all your data intact.`);
        } else if (notice.type === 'safe-mode-recovery') {
          showToast('Recovered from startup issue using your backed-up data.');
        }
      }
    }
  } catch (_) {}
}

// ── Templates Logic ──────────────────────────────────────────
function createFromTemplate(type, folderId = null) {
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

  const page = createPage(icon, title, folderId);
  updatePage(page.id, { content: JSON.stringify({ ops: delta }) });

  if (window.SidebarModule) window.SidebarModule.render();
  navigateToPage(page.id);
  showToast(`Created page from ${type} template!`);
  return page;
}

// ── Export / Import Logic (delegated to ExportService) ────────
async function exportToMarkdown(pageId) {
  return ExportService.exportPageMarkdown(getPage(pageId));
}

async function exportToPdf(pageId) {
  return ExportService.exportPagePdf(
    getPage(pageId),
    AppState.activePage === pageId,
    navigateToPage
  );
}

// ── Knowledge Graph Logic ────────────────────────────────────
let graphNetworkInstance = null;

function renderGraphView() {
  const container = document.getElementById('graph-container');
  if (!container || !window.vis) return;

  if (graphNetworkInstance) {
    graphNetworkInstance.destroy();
    graphNetworkInstance = null;
  }
  container.innerHTML = '';

  if (AppState.pages.length === 0) {
    container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);font-size:14px;">Create pages and link them with [[Page Title]] to explore your Knowledge Graph.</div>';
    return;
  }

  const isLight = document.body.classList.contains('theme-light');
  const nodeBg     = isLight ? '#f8fafc' : '#161820';
  const nodeBorder = isLight ? '#cbd5e1' : '#2e3344';
  const nodeText   = isLight ? '#0f172a' : '#f4f4f6';
  const accentHex  = isLight ? '#4f46e5' : '#6366f1';
  const hiBg       = isLight ? '#e0e7ff' : '#25294a';

  const nodes = new vis.DataSet();
  const edges = new vis.DataSet();

  AppState.pages.forEach(p => {
    nodes.add({
      id: p.id,
      label: `${p.icon || '📄'} ${p.title || 'Untitled'}`,
      shape: 'box',
      margin: 10,
      borderWidth: 1.5,
      color: {
        background: nodeBg,
        border: nodeBorder,
        highlight: { background: hiBg, border: accentHex },
        hover: { background: hiBg, border: accentHex },
      },
      font: { color: nodeText, face: 'Inter, Segoe UI, sans-serif', size: 13 },
    });
  });

  const linkRegex = /\[\[(.*?)\]\]/g;
  AppState.pages.forEach(p => {
    if (!p.content) return;
    const fullText = extractPlainText(p.content);
    let match;
    linkRegex.lastIndex = 0;
    while ((match = linkRegex.exec(fullText)) !== null) {
      const targetTitle = match[1].trim();
      if (!targetTitle) continue;
      const targetPage = AppState.pages.find(
        tp => (tp.title || 'Untitled').trim().toLowerCase() === targetTitle.toLowerCase()
      );
      if (targetPage && targetPage.id !== p.id) {
        edges.add({
          from: p.id,
          to: targetPage.id,
          arrows: 'to',
          color: { color: accentHex, highlight: accentHex },
          smooth: { type: 'continuous' },
        });
      }
    }
  });

  const data = { nodes, edges };
  const options = {
    physics: {
      forceAtlas2Based: { gravitationalConstant: -50, centralGravity: 0.01, springLength: 110, springConstant: 0.08 },
      maxVelocity: 50,
      solver: 'forceAtlas2Based',
      timestep: 0.35,
      stabilization: { iterations: 150 },
    },
    interaction: { hover: true, tooltipDelay: 200 },
  };

  graphNetworkInstance = new vis.Network(container, data, options);

  graphNetworkInstance.on('doubleClick', (params) => {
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
  persistSettings,
  persistStickyNotes,
  persistCalendarPlans,
  persistCollapsedFolders,
  extractPlainText,
  getLocalDateString,
  generateId,
  reorderPage,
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
  reorderFolders,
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
  applyAccent,
  renderHomeDashboard,
  showToast,
};

document.addEventListener('DOMContentLoaded', initApp);
