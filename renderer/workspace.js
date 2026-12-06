/* ─────────────────────────────────────────────────────────────
   WORKSPACE.JS — Notebooks, Sub-Folders, Auto-Sort, Smart Views,
   Action Items Hub, Page Tabs, Split View, Version History,
   Custom Templates, Vault Lock & Rolling Backups
   ───────────────────────────────────────────────────────────── */

'use strict';

const WorkspaceModule = (() => {
  const FOLDER_COLORS = [
    { id: '',        label: 'Default' },
    { id: '#6366f1', label: 'Indigo' },
    { id: '#3b82f6', label: 'Blue' },
    { id: '#10b981', label: 'Emerald' },
    { id: '#eab308', label: 'Amber' },
    { id: '#f43f5e', label: 'Rose' },
    { id: '#a855f7', label: 'Purple' },
    { id: '#ec4899', label: 'Pink' },
  ];

  let splitQuill = null;
  let splitSaveTimer = null;
  let isHistoryOpen = false;
  let smartTab = 'recent';
  let smartTag = null;
  let tasksFilter = 'open'; // 'open' | 'done' | 'all'
  let autoBackupInterval = null;

  // ── Sorting Helpers (delegated to SortUtils) ────────────────
  function sortPages(pages, mode = 'manual') {
    return SortUtils.sortPages(pages, mode);
  }

  function cycleWorkspaceSort() {
    const cur = App.state.settings.workspaceSort || 'manual';
    const next = SortUtils.getNextSortMode(cur);
    App.state.settings.workspaceSort = next;
    App.persistSettings();
    updateWorkspaceSortLabel();
    if (window.SidebarModule) window.SidebarModule.render();
    AppUtils.showToast(`Workspace sort: ${SortUtils.getSortLabel(next)}`);
  }

  function updateWorkspaceSortLabel() {
    const el = document.getElementById('workspace-sort-label');
    if (el) {
      const mode = App.state.settings.workspaceSort || 'manual';
      el.textContent = SortUtils.getSortLabel(mode);
    }
  }

  // ── Folder Helpers (Nesting, Descendants, Lock) ─────────────
  function getFolder(id) {
    return (App.state.folders || []).find(f => f.id === id) || null;
  }

  function isDescendantFolder(candidateParentId, folderId) {
    let cur = candidateParentId;
    const seen = new Set();
    while (cur) {
      if (cur === folderId) return true;
      if (seen.has(cur)) break;
      seen.add(cur);
      const f = getFolder(cur);
      cur = f ? f.parentId : null;
    }
    return false;
  }

  function isFolderLockedNow(folderId) {
    let cur = folderId;
    const seen = new Set();
    while (cur) {
      if (seen.has(cur)) break;
      seen.add(cur);
      const f = getFolder(cur);
      if (!f) break;
      if (f.locked && !App.state.unlockedFolders.has(f.id)) return f;
      cur = f.parentId;
    }
    return null;
  }

  async function unlockFolderPrompt(folderId) {
    const lockedParent = isFolderLockedNow(folderId);
    if (!lockedParent) return true;

    const status = await window.api.getVaultLockStatus();
    if (!status.enabled) {
      App.state.unlockedFolders.add(lockedParent.id);
      if (window.SidebarModule) window.SidebarModule.render();
      return true;
    }

    const pin = await promptPasscode(`Unlock "${lockedParent.name}"`);
    if (pin === null) return false;
    const res = await window.api.verifyVaultLock(pin);
    if (res && res.ok) {
      App.state.unlockedFolders.add(lockedParent.id);
      if (window.SidebarModule) window.SidebarModule.render();
      App.showToast(`Unlocked "${lockedParent.name}"`);
      return true;
    }
    App.showToast('Incorrect passcode');
    return false;
  }

  function promptPasscode(titleText) {
    return new Promise((resolve) => {
      const existing = document.getElementById('passcode-prompt-dialog');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'passcode-prompt-dialog';
      overlay.className = 'move-folder-dialog';
      overlay.innerHTML = `
        <form class="mfd-inner" style="width:340px;">
          <div class="mfd-title">${App.escapeHtml(titleText || 'Enter Passcode')}</div>
          <input type="password" id="ppd-input" class="mfd-new-input" placeholder="Passcode…" autocomplete="off" />
          <div class="mfd-actions">
            <button type="button" id="ppd-cancel" class="danger-btn">Cancel</button>
            <button type="submit" class="primary-btn">Unlock</button>
          </div>
        </form>
      `;
      document.body.appendChild(overlay);
      const input = overlay.querySelector('#ppd-input');
      setTimeout(() => input.focus(), 20);

      overlay.querySelector('#ppd-cancel').addEventListener('click', () => {
        overlay.remove();
        resolve(null);
      });
      overlay.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        const val = input.value;
        overlay.remove();
        resolve(val);
      });
    });
  }

  // ── Folder Overview / Dashboard ─────────────────────────────
  async function openFolderOverview(folderId) {
    const folder = getFolder(folderId);
    if (!folder) return;
    if (isFolderLockedNow(folderId)) {
      const ok = await unlockFolderPrompt(folderId);
      if (!ok) return;
    }

    App.state.activeFolderOverview = folderId;
    App.state.activePage = null;
    if (window.SidebarModule) window.SidebarModule.setActive(null);
    App.showView('folder-overview');
    renderFolderOverview(folderId);
  }

  function renderFolderOverview(folderId) {
    const container = document.getElementById('folder-overview');
    const folder = getFolder(folderId);
    if (!container || !folder) return;

    const subFolders = (App.state.folders || []).filter(f => f.parentId === folderId && !f.archived);
    const sortMode = folder.sortMode || App.state.settings.workspaceSort || 'manual';
    const rawPages = (App.state.pages || []).filter(p => p.folderId === folderId);
    const pages = sortPages(rawPages, sortMode);

    const accentStyle = folder.color ? `border-color:${folder.color}; box-shadow: 0 0 0 2px ${folder.color}22;` : '';

    container.innerHTML = `
      <div class="hub-container">
        <div class="hub-header">
          <div class="hub-title-group">
            <div class="hub-icon-box" style="${accentStyle}">${App.escapeHtml(folder.icon || '📁')}</div>
            <div>
              <h2>${App.escapeHtml(folder.name)}</h2>
              <p class="hub-subtitle">${pages.length} page${pages.length === 1 ? '' : 's'} · ${subFolders.length} sub-folder${subFolders.length === 1 ? '' : 's'}${folder.archived ? ' · Archived' : ''}</p>
            </div>
          </div>

          <div class="hub-actions">
            <select id="fo-sort-select" class="hub-select" title="Sort pages in this notebook">
              <option value="manual" ${sortMode === 'manual' ? 'selected' : ''}>Sort: Manual</option>
              <option value="updated" ${sortMode === 'updated' ? 'selected' : ''}>Sort: Recently Updated</option>
              <option value="created" ${sortMode === 'created' ? 'selected' : ''}>Sort: Recently Created</option>
              <option value="alpha" ${sortMode === 'alpha' ? 'selected' : ''}>Sort: A–Z</option>
              <option value="pinned" ${sortMode === 'pinned' ? 'selected' : ''}>Sort: Pinned First</option>
            </select>
            <button type="button" class="hub-btn" id="fo-btn-settings"><i data-lucide="sliders-horizontal"></i> Settings</button>
            <button type="button" class="hub-btn" id="fo-btn-export-md"><i data-lucide="file-text"></i> Export MD</button>
            <button type="button" class="hub-btn" id="fo-btn-export-pdf"><i data-lucide="file-type-2"></i> Export PDF</button>
            <button type="button" class="hub-btn" id="fo-btn-new-sub"><i data-lucide="folder-plus"></i> Sub-Folder</button>
            <button type="button" class="primary-btn" id="fo-btn-new-page"><i data-lucide="plus"></i> New Page</button>
          </div>
        </div>

        ${subFolders.length > 0 ? `
          <div>
            <div class="nav-section-label" style="padding-left:0;">Sub-Folders</div>
            <div class="hub-cards-grid" id="fo-subfolders-grid"></div>
          </div>
        ` : ''}

        <div>
          <div class="nav-section-label" style="padding-left:0;">Pages</div>
          ${pages.length === 0 ? `
            <div class="sticky-empty-state" style="padding:40px 16px;">
              <i data-lucide="file-text"></i>
              <p>This notebook has no pages yet. Create one to get started.</p>
            </div>
          ` : `<div class="hub-cards-grid" id="fo-pages-grid"></div>`}
        </div>
      </div>
    `;

    const sfGrid = container.querySelector('#fo-subfolders-grid');
    if (sfGrid) {
      subFolders.forEach(sf => {
        const count = (App.state.pages || []).filter(p => p.folderId === sf.id).length;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'hub-page-card';
        card.innerHTML = `
          <div class="hub-card-top">
            <div class="hub-card-title">
              <span>${App.escapeHtml(sf.icon || '📁')}</span>
              <span>${App.escapeHtml(sf.name)}</span>
            </div>
            ${sf.color ? `<span class="folder-color-dot" style="background:${sf.color}"></span>` : ''}
          </div>
          <div class="hub-card-meta">
            <span>${count} page${count === 1 ? '' : 's'}</span>
            <span>Sub-folder</span>
          </div>
        `;
        card.addEventListener('click', () => openFolderOverview(sf.id));
        sfGrid.appendChild(card);
      });
    }

    const pagesGrid = container.querySelector('#fo-pages-grid');
    if (pagesGrid) {
      pages.forEach(page => pagesGrid.appendChild(buildPageSummaryCard(page)));
    }

    container.querySelector('#fo-sort-select').addEventListener('change', (e) => {
      folder.sortMode = e.target.value;
      window.api.saveFolders(App.state.folders);
      if (window.SidebarModule) window.SidebarModule.render();
      renderFolderOverview(folderId);
    });
    container.querySelector('#fo-btn-settings').addEventListener('click', () => openFolderSettings(folderId));
    container.querySelector('#fo-btn-export-md').addEventListener('click', () => exportFolderMarkdown(folderId));
    container.querySelector('#fo-btn-export-pdf').addEventListener('click', () => exportFolderPdf(folderId));
    container.querySelector('#fo-btn-new-sub').addEventListener('click', () => {
      const sub = App.createFolder('New Sub-Folder', folderId);
      if (window.SidebarModule) window.SidebarModule.render();
      renderFolderOverview(folderId);
      setTimeout(() => {
        if (window.SidebarModule && window.SidebarModule.startFolderRename) {
          window.SidebarModule.startFolderRename(sub.id);
        }
      }, 80);
    });
    container.querySelector('#fo-btn-new-page').addEventListener('click', () => App.createPageInFolder(folderId));

    App.refreshIcons();
  }

  function buildPageSummaryCard(page) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'hub-page-card';
    const preview = (App.extractPlainText ? App.extractPlainText(page.content) : '').trim().slice(0, 120) || 'Empty page';
    const updated = page.updatedAt ? new Date(page.updatedAt).toLocaleDateString() : '';
    const statusHtml = page.status
      ? `<span class="status-pill status-${App.escapeHtml(page.status)}">${App.escapeHtml(page.status.replace('-', ' '))}</span>`
      : '';

    card.innerHTML = `
      <div class="hub-card-top">
        <div class="hub-card-title">
          <span>${App.escapeHtml(page.icon || '📄')}</span>
          <span>${App.escapeHtml(page.title || 'Untitled')}</span>
        </div>
        ${statusHtml}
      </div>
      <div class="hub-card-snippet">${App.escapeHtml(preview)}</div>
      <div class="hub-card-meta">
        <span>${updated ? `Updated ${updated}` : ''}</span>
        <span>${(page.tags || []).slice(0, 2).map(t => '#' + App.escapeHtml(t)).join(' ')}</span>
      </div>
    `;
    card.addEventListener('click', () => App.navigateToPage(page.id));
    return card;
  }

  // ── Folder / Notebook Settings Modal ────────────────────────
  function openFolderSettings(folderId) {
    const folder = getFolder(folderId);
    if (!folder) return;

    const overlay = document.getElementById('folder-settings-overlay');
    const body = document.getElementById('folder-settings-body');
    if (!overlay || !body) return;

    const allTemplates = [
      { id: '', name: 'Blank Page (Default)' },
      { id: 'meeting', name: 'Meeting Notes' },
      { id: 'journal', name: 'Daily Journal' },
      { id: 'bug', name: 'Bug Report' },
      ...(App.state.customTemplates || []).map(t => ({ id: t.id, name: `Custom: ${t.name}` })),
    ];

    const parentOptions = (App.state.folders || [])
      .filter(f => f.id !== folderId && !isDescendantFolder(f.id, folderId))
      .map(f => `<option value="${f.id}" ${folder.parentId === f.id ? 'selected' : ''}>${App.escapeHtml(f.icon || '📁')} ${App.escapeHtml(f.name)}</option>`)
      .join('');

    body.innerHTML = `
      <div class="form-field">
        <label>Notebook Name</label>
        <input id="fs-name" class="form-control" type="text" value="${App.escapeHtml(folder.name)}" />
      </div>

      <div class="form-field">
        <label>Color Accent</label>
        <div class="color-dots-row" id="fs-colors">
          ${FOLDER_COLORS.map(c => `
            <button type="button" class="folder-accent-choice ${(folder.color || '') === c.id ? 'active' : ''}" data-color="${c.id}" title="${c.label}" style="background:${c.id || 'var(--text-muted)'};"></button>
          `).join('')}
        </div>
      </div>

      <div class="form-field">
        <label>Auto-Sort Pages</label>
        <select id="fs-sort" class="form-control">
          <option value="manual" ${(folder.sortMode || 'manual') === 'manual' ? 'selected' : ''}>Manual (Drag & Drop)</option>
          <option value="updated" ${folder.sortMode === 'updated' ? 'selected' : ''}>Recently Updated</option>
          <option value="created" ${folder.sortMode === 'created' ? 'selected' : ''}>Recently Created</option>
          <option value="alpha" ${folder.sortMode === 'alpha' ? 'selected' : ''}>Alphabetical (A–Z)</option>
          <option value="pinned" ${folder.sortMode === 'pinned' ? 'selected' : ''}>Pinned First + Recent</option>
        </select>
      </div>

      <div class="form-field">
        <label>Default Template for New Pages</label>
        <select id="fs-template" class="form-control">
          ${allTemplates.map(t => `<option value="${t.id}" ${(folder.defaultTemplate || '') === t.id ? 'selected' : ''}>${App.escapeHtml(t.name)}</option>`).join('')}
        </select>
      </div>

      <div class="form-field">
        <label>Parent Folder (Nesting)</label>
        <select id="fs-parent" class="form-control">
          <option value="">— Top Level —</option>
          ${parentOptions}
        </select>
      </div>

      <div class="form-row-inline" style="justify-content: space-between;">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input type="checkbox" id="fs-locked" ${folder.locked ? 'checked' : ''} />
          <span>Lock notebook (requires Vault passcode)</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input type="checkbox" id="fs-archived" ${folder.archived ? 'checked' : ''} />
          <span>Archive</span>
        </label>
      </div>

      <div class="mfd-actions">
        <button type="button" id="fs-cancel" class="danger-btn">Cancel</button>
        <button type="button" id="fs-save" class="primary-btn">Save Settings</button>
      </div>
    `;

    let selectedColor = folder.color || '';
    body.querySelectorAll('.folder-accent-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        body.querySelectorAll('.folder-accent-choice').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        selectedColor = btn.dataset.color || '';
      });
    });

    body.querySelector('#fs-cancel').addEventListener('click', () => overlay.classList.add('hidden'));
    body.querySelector('#fs-save').addEventListener('click', async () => {
      const wantLock = body.querySelector('#fs-locked').checked;
      if (wantLock) {
        const status = await window.api.getVaultLockStatus();
        if (!status.enabled) {
          App.showToast('Set a Vault passcode in Vault & Backup first to lock notebooks.');
          openVaultSettings();
          return;
        }
      }

      const newName = body.querySelector('#fs-name').value.trim() || folder.name;
      folder.name = newName;
      folder.color = selectedColor || null;
      folder.sortMode = body.querySelector('#fs-sort').value;
      folder.defaultTemplate = body.querySelector('#fs-template').value || null;
      folder.parentId = body.querySelector('#fs-parent').value || null;
      folder.locked = wantLock;
      folder.archived = body.querySelector('#fs-archived').checked;

      (App.state.pages || []).forEach(p => {
        if (p.folderId === folderId) p.folderName = newName;
      });

      window.api.saveFolders(App.state.folders);
      window.api.savePages(App.state.pages);
      overlay.classList.add('hidden');

      if (window.SidebarModule) window.SidebarModule.render();
      if (App.state.activeView === 'folder-overview' && App.state.activeFolderOverview === folderId) {
        renderFolderOverview(folderId);
      }
      App.showToast('Notebook settings saved');
    });

    overlay.classList.remove('hidden');
    App.refreshIcons();
  }

  // ── Batch Notebook Export (delegated to ExportService) ──────
  async function exportFolderMarkdown(folderId) {
    const folder = getFolder(folderId);
    const pages = (App.state.pages || []).filter(p => p.folderId === folderId);
    return ExportService.exportNotebookMarkdown(folder, pages);
  }

  async function exportFolderPdf(folderId) {
    const folder = getFolder(folderId);
    const pages = (App.state.pages || []).filter(p => p.folderId === folderId);
    return ExportService.exportNotebookPdf(folder, pages);
  }

  // ── Smart Views & Tag Explorer ──────────────────────────────
  function openSmartView(tab = 'recent', tag = null) {
    smartTab = tab;
    smartTag = tag;
    App.state.activePage = null;
    if (window.SidebarModule) window.SidebarModule.setActive(null);
    App.showView('smart-view');
    renderSmartView();
  }

  function renderSmartView() {
    const container = document.getElementById('smart-view');
    if (!container) return;

    const allPages = (App.state.pages || []).filter(p => !p.folderId || !isFolderLockedNow(p.folderId));
    const allTags = App.getAllTags ? App.getAllTags() : [];
    const weekAgo = Date.now() - 7 * 86400000;

    let pages = [];
    if (smartTab === 'recent') {
      pages = allPages.filter(p => (p.updatedAt || 0) >= weekAgo).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } else if (smartTab === 'unfiled') {
      pages = allPages.filter(p => !p.folderId).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } else if (smartTab === 'diagrams') {
      pages = allPages.filter(p => p.content && (p.content.includes('"diagram"') || p.content.includes('"sketch"')));
    } else if (smartTab === 'tag') {
      const target = smartTag || allTags[0] || '';
      smartTag = target;
      pages = target ? allPages.filter(p => (p.tags || []).includes(target)) : [];
    }

    container.innerHTML = `
      <div class="hub-container">
        <div class="hub-header">
          <div class="hub-title-group">
            <div class="hub-icon-box"><i data-lucide="layers" style="color:var(--accent);"></i></div>
            <div>
              <h2>Smart Views & Tag Explorer</h2>
              <p class="hub-subtitle">Automatically organized views across your unlocked notebooks</p>
            </div>
          </div>
        </div>

        <div class="smart-tabs-row">
          <button type="button" class="smart-tab-btn ${smartTab === 'recent' ? 'active' : ''}" data-tab="recent">Recent (7 Days)</button>
          <button type="button" class="smart-tab-btn ${smartTab === 'unfiled' ? 'active' : ''}" data-tab="unfiled">Unfiled Pages</button>
          <button type="button" class="smart-tab-btn ${smartTab === 'diagrams' ? 'active' : ''}" data-tab="diagrams">With Diagrams & Sketches</button>
          <button type="button" class="smart-tab-btn ${smartTab === 'tag' ? 'active' : ''}" data-tab="tag">By #Tag</button>
        </div>

        ${smartTab === 'tag' ? `
          <div class="smart-tags-strip">
            ${allTags.length === 0
              ? '<span style="font-size:12.5px;color:var(--text-muted);">No tags created yet.</span>'
              : allTags.map(t => `<button type="button" class="smart-tab-btn ${smartTag === t ? 'active' : ''}" data-tag="${App.escapeHtml(t)}">#${App.escapeHtml(t)}</button>`).join('')}
          </div>
        ` : ''}

        ${pages.length === 0
          ? `<div class="sticky-empty-state" style="padding:48px 16px;"><i data-lucide="layers"></i><p>No matching pages in this smart view.</p></div>`
          : `<div class="hub-cards-grid" id="sv-grid"></div>`}
      </div>
    `;

    const grid = container.querySelector('#sv-grid');
    if (grid) {
      pages.forEach(p => grid.appendChild(buildPageSummaryCard(p)));
    }

    container.querySelectorAll('.smart-tab-btn[data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        smartTab = btn.dataset.tab;
        renderSmartView();
      });
    });

    container.querySelectorAll('.smart-tab-btn[data-tag]').forEach(btn => {
      btn.addEventListener('click', () => {
        smartTag = btn.dataset.tag;
        renderSmartView();
      });
    });

    App.refreshIcons();
  }

  // ── Unified Action Items / Checklists Hub ───────────────────
  function extractPageTasks(page) {
    if (!page.content) return [];
    let parsed;
    try { parsed = JSON.parse(page.content); } catch { return []; }
    const ops = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.ops) ? parsed.ops : null);
    if (!ops) return [];

    const tasks = [];
    let currentLine = '';

    ops.forEach((op, opIdx) => {
      if (typeof op.insert !== 'string') {
        currentLine = '';
        return;
      }
      const parts = op.insert.split('\n');
      parts.forEach((part, partIdx) => {
        currentLine += part;
        const isLastPart = partIdx === parts.length - 1;
        if (!isLastPart) {
          const listAttr = op.attributes && op.attributes.list;
          if (listAttr === 'checked' || listAttr === 'unchecked' || listAttr === 'check') {
            const text = currentLine.trim();
            if (text) {
              tasks.push({
                pageId: page.id,
                opIdx,
                checked: listAttr === 'checked',
                text,
              });
            }
          }
          currentLine = '';
        }
      });
    });

    return tasks;
  }

  function updateOpenTasksBadge() {
    const badge = document.getElementById('tasks-open-badge');
    if (!badge) return;
    let openCount = 0;
    (App.state.pages || []).forEach(p => {
      if (p.folderId && isFolderLockedNow(p.folderId)) return;
      extractPageTasks(p).forEach(t => { if (!t.checked) openCount++; });
    });
    badge.textContent = String(openCount);
    badge.classList.toggle('hidden', openCount === 0);
  }

  function toggleTaskInPage(pageId, opIdx) {
    const page = App.getPage(pageId);
    if (!page || !page.content) return;
    let parsed;
    try { parsed = JSON.parse(page.content); } catch { return; }
    const ops = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.ops) ? parsed.ops : null);
    if (!ops || !ops[opIdx] || !ops[opIdx].attributes) return;

    const cur = ops[opIdx].attributes.list;
    ops[opIdx].attributes.list = cur === 'checked' ? 'unchecked' : 'checked';
    const nextContent = JSON.stringify(Array.isArray(parsed) ? ops : { ...parsed, ops });
    App.updatePage(pageId, { content: nextContent });

    if (App.state.activePage === pageId && window.EditorModule) {
      window.EditorModule.loadPage(App.getPage(pageId));
    }
    updateOpenTasksBadge();
    renderTasksView();
  }

  function openTasksView() {
    App.state.activePage = null;
    if (window.SidebarModule) window.SidebarModule.setActive(null);
    App.showView('tasks-view');
    renderTasksView();
  }

  function renderTasksView() {
    const container = document.getElementById('tasks-view');
    if (!container) return;

    const groups = [];
    let totalOpen = 0;
    let totalDone = 0;

    (App.state.pages || []).forEach(p => {
      if (p.folderId && isFolderLockedNow(p.folderId)) return;
      const all = extractPageTasks(p);
      if (all.length === 0) return;
      all.forEach(t => { if (t.checked) totalDone++; else totalOpen++; });

      const visible = all.filter(t => {
        if (tasksFilter === 'open') return !t.checked;
        if (tasksFilter === 'done') return t.checked;
        return true;
      });
      if (visible.length > 0) {
        groups.push({ page: p, tasks: visible });
      }
    });

    container.innerHTML = `
      <div class="hub-container">
        <div class="hub-header">
          <div class="hub-title-group">
            <div class="hub-icon-box"><i data-lucide="check-circle-2" style="color:var(--success);"></i></div>
            <div>
              <h2>Action Items</h2>
              <p class="hub-subtitle">${totalOpen} open · ${totalDone} completed across all checklists</p>
            </div>
          </div>
          <div class="smart-tabs-row">
            <button type="button" class="smart-tab-btn ${tasksFilter === 'open' ? 'active' : ''}" data-tf="open">Open (${totalOpen})</button>
            <button type="button" class="smart-tab-btn ${tasksFilter === 'done' ? 'active' : ''}" data-tf="done">Completed (${totalDone})</button>
            <button type="button" class="smart-tab-btn ${tasksFilter === 'all' ? 'active' : ''}" data-tf="all">All (${totalOpen + totalDone})</button>
          </div>
        </div>

        ${groups.length === 0 ? `
          <div class="sticky-empty-state" style="padding:48px 16px;">
            <i data-lucide="check-circle-2"></i>
            <p>${tasksFilter === 'open' ? 'All caught up! Add checklists in any page using /todo or the toolbar.' : 'No tasks in this filter.'}</p>
          </div>
        ` : `<div id="tasks-groups-list" style="display:flex;flex-direction:column;gap:12px;"></div>`}
      </div>
    `;

    const listEl = container.querySelector('#tasks-groups-list');
    if (listEl) {
      groups.forEach(({ page, tasks }) => {
        const folder = page.folderId ? getFolder(page.folderId) : null;
        const groupEl = document.createElement('div');
        groupEl.className = 'task-group';
        groupEl.innerHTML = `
          <div class="task-group-header">
            <span>${App.escapeHtml(page.icon || '📄')} ${App.escapeHtml(page.title || 'Untitled')}</span>
            <span style="font-size:11px;font-weight:500;color:var(--text-muted);">${folder ? App.escapeHtml(folder.name) : 'Workspace'}</span>
          </div>
        `;
        groupEl.querySelector('.task-group-header').addEventListener('click', () => App.navigateToPage(page.id));

        tasks.forEach(t => {
          const row = document.createElement('div');
          row.className = `task-item-row${t.checked ? ' checked' : ''}`;
          row.innerHTML = `
            <input type="checkbox" ${t.checked ? 'checked' : ''} />
            <span class="task-item-label">${App.escapeHtml(t.text)}</span>
            <button type="button" class="task-item-open">Open</button>
          `;
          row.querySelector('input').addEventListener('change', () => toggleTaskInPage(page.id, t.opIdx));
          row.querySelector('.task-item-open').addEventListener('click', () => App.navigateToPage(page.id));
          groupEl.appendChild(row);
        });

        listEl.appendChild(groupEl);
      });
    }

    container.querySelectorAll('.smart-tab-btn[data-tf]').forEach(btn => {
      btn.addEventListener('click', () => {
        tasksFilter = btn.dataset.tf;
        renderTasksView();
      });
    });

    App.refreshIcons();
  }

  // ── Page Tabs & Split View ──────────────────────────────────
  function ensureTab(pageId) {
    if (!pageId) return;
    if (!App.state.openTabs.includes(pageId)) {
      App.state.openTabs.push(pageId);
      if (App.state.openTabs.length > 10) {
        App.state.openTabs.shift();
      }
    }
    renderTabs();
  }

  function closeTab(pageId) {
    const idx = App.state.openTabs.indexOf(pageId);
    if (idx === -1) return;
    App.state.openTabs.splice(idx, 1);

    if (App.state.activePage === pageId) {
      const nextId = App.state.openTabs[idx] || App.state.openTabs[idx - 1] || null;
      if (nextId && App.getPage(nextId)) {
        App.navigateToPage(nextId);
      } else {
        App.state.activePage = null;
        if (window.SidebarModule) window.SidebarModule.setActive(null);
        App.showView('empty');
      }
    }
    renderTabs();
  }

  function renderTabs() {
    const bar = document.getElementById('editor-tabs-bar');
    const list = document.getElementById('editor-tabs-list');
    if (!bar || !list) return;

    App.state.openTabs = App.state.openTabs.filter(id => Boolean(App.getPage(id)));
    if (App.state.openTabs.length === 0) {
      bar.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    bar.classList.remove('hidden');
    list.innerHTML = '';

    App.state.openTabs.forEach(id => {
      const page = App.getPage(id);
      if (!page) return;
      const tab = document.createElement('div');
      tab.className = `editor-tab${App.state.activePage === id ? ' active' : ''}`;
      tab.title = page.title || 'Untitled';
      tab.innerHTML = `
        <span class="editor-tab-icon">${App.escapeHtml(page.icon || '📄')}</span>
        <span class="editor-tab-title">${App.escapeHtml(page.title || 'Untitled')}</span>
        <button type="button" class="editor-tab-close" title="Close tab">×</button>
      `;
      tab.addEventListener('click', (e) => {
        if (e.target.closest('.editor-tab-close')) {
          e.stopPropagation();
          closeTab(id);
        } else {
          App.navigateToPage(id);
        }
      });
      list.appendChild(tab);
    });
  }

  function initSplitQuill() {
    if (splitQuill || !window.Quill) return;
    splitQuill = new Quill('#split-quill-editor', {
      theme: 'snow',
      modules: { toolbar: false },
      placeholder: 'Select a page to view or edit side-by-side…',
    });

    splitQuill.on('text-change', (_d, _o, source) => {
      if (source !== Quill.sources.USER || !App.state.splitPageId) return;
      clearTimeout(splitSaveTimer);
      const targetId = App.state.splitPageId;
      splitSaveTimer = setTimeout(() => {
        const content = JSON.stringify(splitQuill.getContents());
        App.updatePage(targetId, { content });
        if (App.state.activePage === targetId && window.EditorModule) {
          window.EditorModule.loadPage(App.getPage(targetId));
        }
      }, 500);
    });
  }

  function openSplitView(pageId = null) {
    const pane = document.getElementById('split-editor-pane');
    const select = document.getElementById('split-page-select');
    const btn = document.getElementById('btn-split-view');
    if (!pane || !select) return;

    initSplitQuill();
    pane.classList.remove('hidden');
    if (btn) btn.classList.add('active');

    const candidates = (App.state.pages || []).filter(p => !p.folderId || !isFolderLockedNow(p.folderId));
    if (!pageId) {
      const other = candidates.find(p => p.id !== App.state.activePage) || candidates[0];
      pageId = other ? other.id : null;
    }
    App.state.splitPageId = pageId;

    select.innerHTML = candidates
      .map(p => `<option value="${p.id}" ${p.id === pageId ? 'selected' : ''}>${App.escapeHtml(p.icon || '📄')} ${App.escapeHtml(p.title || 'Untitled')}</option>`)
      .join('');

    loadSplitPage(pageId);
  }

  function loadSplitPage(pageId) {
    if (!splitQuill) return;
    App.state.splitPageId = pageId;
    const page = App.getPage(pageId);
    if (!page) {
      splitQuill.setContents([], 'silent');
      return;
    }
    if (page.content) {
      try {
        splitQuill.setContents(JSON.parse(page.content), 'silent');
      } catch {
        splitQuill.setText(page.content, 'silent');
      }
    } else {
      splitQuill.setContents([], 'silent');
    }
  }

  function closeSplitView() {
    const pane = document.getElementById('split-editor-pane');
    const btn = document.getElementById('btn-split-view');
    if (pane) pane.classList.add('hidden');
    if (btn) btn.classList.remove('active');
    App.state.splitPageId = null;
  }

  function toggleSplitView() {
    const pane = document.getElementById('split-editor-pane');
    if (!pane || pane.classList.contains('hidden')) openSplitView();
    else closeSplitView();
  }

  // ── Version History / Local Snapshots ───────────────────────
  function captureSnapshot(pageId, manual = false) {
    const page = App.getPage(pageId);
    if (!page) return;
    if (!App.state.snapshots) App.state.snapshots = {};
    const list = App.state.snapshots[pageId] || [];

    const now = Date.now();
    if (!manual && list.length > 0) {
      const latest = list[0];
      if (now - latest.createdAt < 5 * 60 * 1000) return;
      if (latest.content === page.content && latest.title === page.title) return;
    }

    list.unshift({
      id: App.generateId(),
      title: page.title || 'Untitled',
      content: page.content || '',
      createdAt: now,
    });
    App.state.snapshots[pageId] = list.slice(0, 12);
    window.api.saveSnapshots(App.state.snapshots);

    if (isHistoryOpen && App.state.activePage === pageId) {
      renderHistoryPanel(pageId);
    }
    if (manual) App.showToast('Snapshot saved');
  }

  function toggleHistoryPanel() {
    const panel = document.getElementById('history-panel');
    if (!panel) return;
    isHistoryOpen = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !isHistoryOpen);
    if (isHistoryOpen && App.state.activePage) {
      renderHistoryPanel(App.state.activePage);
    }
  }

  function renderHistoryPanel(pageId) {
    const listEl = document.getElementById('history-list');
    if (!listEl) return;

    const snaps = (App.state.snapshots && App.state.snapshots[pageId]) || [];
    listEl.innerHTML = '';

    if (snaps.length === 0) {
      listEl.innerHTML = '<li class="outline-empty">No snapshots yet.<br><small>Snapshots save automatically as you edit, or click Snapshot above.</small></li>';
      return;
    }

    snaps.forEach(snap => {
      const li = document.createElement('li');
      li.className = 'history-item';
      const timeStr = new Date(snap.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const preview = (App.extractPlainText ? App.extractPlainText(snap.content) : '').trim().slice(0, 100) || 'Empty page';

      li.innerHTML = `
        <div class="history-item-top">
          <span>${App.escapeHtml(timeStr)}</span>
          <span style="color:var(--text-muted);font-weight:400;">${App.escapeHtml(snap.title || 'Untitled')}</span>
        </div>
        <div class="history-item-preview">${App.escapeHtml(preview)}</div>
        <button type="button" class="history-restore-btn">Restore Version</button>
      `;

      li.querySelector('.history-restore-btn').addEventListener('click', () => {
        captureSnapshot(pageId, true);
        App.updatePage(pageId, { title: snap.title, content: snap.content });
        const updated = App.getPage(pageId);
        if (updated && window.EditorModule) window.EditorModule.loadPage(updated);
        if (window.SidebarModule) window.SidebarModule.render();
        App.showToast('Restored version snapshot');
      });

      listEl.appendChild(li);
    });
  }

  // ── Custom User Templates ───────────────────────────────────
  function savePageAsTemplate(pageId) {
    const page = App.getPage(pageId);
    if (!page) return;
    const name = (page.title || '').trim() || 'Custom Template';
    const tpl = {
      id: 'tpl_' + Date.now().toString(36),
      name,
      icon: page.icon || '📄',
      content: page.content || '',
    };
    App.state.customTemplates.unshift(tpl);
    window.api.saveTemplates(App.state.customTemplates);
    renderCustomTemplates();
    App.showToast(`Saved "${name}" as a reusable template`);
  }

  function renderCustomTemplates() {
    const list = document.getElementById('templates-list');
    if (!list) return;

    list.querySelectorAll('.custom-template-wrap').forEach(el => el.remove());

    (App.state.customTemplates || []).forEach(tpl => {
      const wrap = document.createElement('div');
      wrap.className = 'template-btn-wrap custom-template-wrap';
      wrap.innerHTML = `
        <button class="template-btn" type="button" style="width:100%;">
          <div class="template-icon"><span style="font-size:18px;">${App.escapeHtml(tpl.icon || '📄')}</span></div>
          <div class="template-info">
            <div class="template-name">${App.escapeHtml(tpl.name)}</div>
            <div class="template-desc">Custom user template</div>
          </div>
        </button>
        <button type="button" class="icon-btn template-delete-btn" title="Delete custom template">
          <i data-lucide="trash-2"></i>
        </button>
      `;

      wrap.querySelector('.template-btn').addEventListener('click', () => {
        document.getElementById('templates-overlay').classList.add('hidden');
        const page = App.createPage(tpl.icon || '📄', tpl.name);
        App.updatePage(page.id, { content: tpl.content || '' });
        if (window.SidebarModule) window.SidebarModule.render();
        App.navigateToPage(page.id);
        App.showToast(`Created page from "${tpl.name}"`);
      });

      wrap.querySelector('.template-delete-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        App.state.customTemplates = App.state.customTemplates.filter(t => t.id !== tpl.id);
        window.api.saveTemplates(App.state.customTemplates);
        renderCustomTemplates();
      });

      list.appendChild(wrap);
    });

    App.refreshIcons();
  }

  // ── Vault Security & Rolling Auto-Backups ───────────────────
  async function checkStartupVaultLock() {
    const status = await window.api.getVaultLockStatus();
    const lockBtn = document.getElementById('btn-lock-vault');
    if (lockBtn) lockBtn.classList.toggle('hidden', !status.enabled);
    if (status.enabled) {
      showVaultLockScreen();
    }
  }

  function showVaultLockScreen() {
    const overlay = document.getElementById('vault-lock-overlay');
    const input = document.getElementById('vault-unlock-input');
    const err = document.getElementById('vault-unlock-error');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    if (err) err.classList.add('hidden');
    if (input) {
      input.value = '';
      setTimeout(() => input.focus(), 40);
    }
    App.refreshIcons();
  }

  async function runRollingBackup(force = false) {
    return BackupService.runRollingBackup(App.state, App.persistSettings, force);
  }

  async function openVaultSettings() {
    const overlay = document.getElementById('vault-settings-overlay');
    const body = document.getElementById('vault-settings-body');
    if (!overlay || !body) return;

    const lockStatus = await window.api.getVaultLockStatus();
    const autoDir = App.state.settings.autoBackupDir || '';
    const autoEnabled = Boolean(App.state.settings.autoBackupEnabled);

    body.innerHTML = `
      <div class="vault-section">
        <h4>Vault Passcode Lock</h4>
        <p>${lockStatus.enabled ? 'Vault lock is currently ENABLED. Required on startup and for locked notebooks.' : 'Protect your offline vault on startup and lock sensitive notebooks with a passcode.'}</p>
        <div class="form-row-inline">
          <input id="vs-pin-input" class="form-control" type="password" placeholder="${lockStatus.enabled ? 'New passcode (min 4 chars)…' : 'Set passcode (min 4 chars)…'}" />
          <button type="button" id="vs-pin-save" class="primary-btn">${lockStatus.enabled ? 'Update' : 'Enable'}</button>
        </div>
        ${lockStatus.enabled ? `
          <div class="form-row-inline" style="justify-content:space-between;">
            <button type="button" id="vs-lock-now" class="hub-btn"><i data-lucide="lock"></i> Lock Vault Now</button>
            <button type="button" id="vs-pin-disable" class="danger-btn">Disable Lock</button>
          </div>
        ` : ''}
      </div>

      <div class="vault-section">
        <h4>Automatic Rolling Local Backups</h4>
        <p>Automatically saves daily JSON snapshots (keeps the last 7 days) to a local folder.</p>
        <div class="form-row-inline">
          <input id="vs-backup-dir" class="form-control" type="text" readonly value="${App.escapeHtml(autoDir)}" placeholder="No folder selected…" />
          <button type="button" id="vs-choose-dir" class="hub-btn">Browse…</button>
        </div>
        <div class="form-row-inline" style="justify-content:space-between;">
          <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
            <input type="checkbox" id="vs-backup-enabled" ${autoEnabled ? 'checked' : ''} />
            <span>Enable automatic daily backups</span>
          </label>
          <button type="button" id="vs-backup-now" class="hub-btn"><i data-lucide="hard-drive"></i> Backup Now</button>
        </div>
      </div>
    `;

    body.querySelector('#vs-pin-save').addEventListener('click', async () => {
      const pin = body.querySelector('#vs-pin-input').value;
      try {
        await window.api.setVaultLock({ enabled: true, pin });
        const lockBtn = document.getElementById('btn-lock-vault');
        if (lockBtn) lockBtn.classList.remove('hidden');
        App.showToast('Vault passcode enabled');
        openVaultSettings();
      } catch (err) {
        App.showToast(err.message || 'Passcode must be at least 4 characters');
      }
    });

    const btnDisable = body.querySelector('#vs-pin-disable');
    if (btnDisable) {
      btnDisable.addEventListener('click', async () => {
        await window.api.setVaultLock({ enabled: false });
        const lockBtn = document.getElementById('btn-lock-vault');
        if (lockBtn) lockBtn.classList.add('hidden');
        App.showToast('Vault passcode disabled');
        openVaultSettings();
      });
    }

    const btnLockNow = body.querySelector('#vs-lock-now');
    if (btnLockNow) {
      btnLockNow.addEventListener('click', () => {
        overlay.classList.add('hidden');
        showVaultLockScreen();
      });
    }

    body.querySelector('#vs-choose-dir').addEventListener('click', async () => {
      const chosen = await window.api.chooseBackupDir();
      if (chosen) {
        App.state.settings.autoBackupDir = chosen;
        App.persistSettings();
        body.querySelector('#vs-backup-dir').value = chosen;
      }
    });

    body.querySelector('#vs-backup-enabled').addEventListener('change', (e) => {
      App.state.settings.autoBackupEnabled = e.target.checked;
      App.persistSettings();
      if (e.target.checked) runRollingBackup(false);
    });

    body.querySelector('#vs-backup-now').addEventListener('click', async () => {
      if (!App.state.settings.autoBackupDir) {
        App.showToast('Please choose a backup folder first.');
        return;
      }
      const ok = await runRollingBackup(true);
      if (ok) App.showToast('Rolling backup written successfully');
    });

    overlay.classList.remove('hidden');
    App.refreshIcons();
  }

  // ── Init ────────────────────────────────────────────────────
  function init() {
    updateWorkspaceSortLabel();
    updateOpenTasksBadge();
    renderCustomTemplates();
    checkStartupVaultLock();

    const btnSort = document.getElementById('btn-workspace-sort');
    if (btnSort) btnSort.addEventListener('click', cycleWorkspaceSort);

    const btnTasks = document.getElementById('btn-smart-tasks');
    if (btnTasks) btnTasks.addEventListener('click', openTasksView);

    const btnSmart = document.getElementById('btn-smart-views');
    if (btnSmart) btnSmart.addEventListener('click', () => openSmartView('recent'));

    const btnVault = document.getElementById('btn-vault-settings');
    if (btnVault) btnVault.addEventListener('click', openVaultSettings);

    const btnLockVault = document.getElementById('btn-lock-vault');
    if (btnLockVault) btnLockVault.addEventListener('click', showVaultLockScreen);

    const btnSplit = document.getElementById('btn-split-view');
    if (btnSplit) btnSplit.addEventListener('click', toggleSplitView);

    const btnCloseSplit = document.getElementById('btn-close-split');
    if (btnCloseSplit) btnCloseSplit.addEventListener('click', closeSplitView);

    const splitSelect = document.getElementById('split-page-select');
    if (splitSelect) {
      splitSelect.addEventListener('change', (e) => loadSplitPage(e.target.value));
    }

    const btnHistory = document.getElementById('btn-page-history');
    if (btnHistory) btnHistory.addEventListener('click', toggleHistoryPanel);

    const btnCloseHistory = document.getElementById('btn-close-history');
    if (btnCloseHistory) {
      btnCloseHistory.addEventListener('click', () => {
        isHistoryOpen = false;
        const hp = document.getElementById('history-panel');
        if (hp) hp.classList.add('hidden');
      });
    }

    const btnSaveSnap = document.getElementById('btn-save-snapshot');
    if (btnSaveSnap) {
      btnSaveSnap.addEventListener('click', () => {
        if (App.state.activePage) captureSnapshot(App.state.activePage, true);
      });
    }

    const statusSelect = document.getElementById('page-status-select');
    if (statusSelect) {
      statusSelect.addEventListener('change', (e) => {
        if (!App.state.activePage) return;
        App.updatePage(App.state.activePage, { status: e.target.value || '' });
        if (window.SidebarModule) window.SidebarModule.render();
      });
    }

    // Modal close hooks
    const fsOverlay = document.getElementById('folder-settings-overlay');
    const fsClose = document.getElementById('btn-close-folder-settings');
    if (fsClose && fsOverlay) fsClose.addEventListener('click', () => fsOverlay.classList.add('hidden'));
    if (fsOverlay) fsOverlay.addEventListener('click', (e) => { if (e.target === fsOverlay) fsOverlay.classList.add('hidden'); });

    const vsOverlay = document.getElementById('vault-settings-overlay');
    const vsClose = document.getElementById('btn-close-vault-settings');
    if (vsClose && vsOverlay) vsClose.addEventListener('click', () => vsOverlay.classList.add('hidden'));
    if (vsOverlay) vsOverlay.addEventListener('click', (e) => { if (e.target === vsOverlay) vsOverlay.classList.add('hidden'); });

    const unlockForm = document.getElementById('vault-unlock-form');
    if (unlockForm) {
      unlockForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('vault-unlock-input');
        const err = document.getElementById('vault-unlock-error');
        const res = await window.api.verifyVaultLock(input ? input.value : '');
        if (res && res.ok) {
          document.getElementById('vault-lock-overlay').classList.add('hidden');
          if (err) err.classList.add('hidden');
        } else {
          if (err) err.classList.remove('hidden');
          if (input) input.select();
        }
      });
    }

    runRollingBackup(false);
    autoBackupInterval = setInterval(() => runRollingBackup(false), 30 * 60 * 1000);
  }

  return {
    init,
    sortPages,
    getFolder,
    isDescendantFolder,
    isFolderLockedNow,
    unlockFolderPrompt,
    openFolderOverview,
    renderFolderOverview,
    openFolderSettings,
    exportFolderMarkdown,
    exportFolderPdf,
    openSmartView,
    openTasksView,
    updateOpenTasksBadge,
    ensureTab,
    closeTab,
    renderTabs,
    openSplitView,
    closeSplitView,
    toggleSplitView,
    captureSnapshot,
    renderHistoryPanel,
    savePageAsTemplate,
    renderCustomTemplates,
    openVaultSettings,
    showVaultLockScreen,
  };
})();

window.WorkspaceModule = WorkspaceModule;
